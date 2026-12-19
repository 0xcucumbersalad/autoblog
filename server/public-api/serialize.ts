// Owner: public-api agent. Data loading + serializers producing exactly the docs-api-contract.md shapes.
import { and, count, desc, eq, sql } from "drizzle-orm";
import { canonicalBaseFor, normalizeDomain } from "../blog";
import type { Db } from "../db";
import { domains, posts, sites } from "../db/schema";

export interface ApiSite {
  id: string;
  name: string;
  domain: string;
  blogUrl: string;
  description: string;
  language: "en";
}

export interface ApiPostSummary {
  id: string;
  slug: string;
  title: string;
  description: string;
  url: string;
  publishedAt: string;
  updatedAt: string;
  readingMinutes: number;
  keyword: string | null;
  type: string | null;
}

export interface ApiPost extends ApiPostSummary {
  html: string;
  markdown: string;
  faq: { q: string; a: string }[];
}

/** Mirrors server/blog/index.ts `SLUG_RE` (not exported there). */
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/;

/** Mirrors server/blog/index.ts `minutesFromChars` (not exported there) so API and blog agree. */
export const readingMinutesFromChars = (chars: number) => Math.max(1, Math.round(chars / 6 / 220));

export interface SiteRecord {
  id: string;
  slug: string;
  domain: string;
  blogTitle: string;
  description: string;
  /** Canonical blog base URL, no trailing slash (same logic as the blog renderer). */
  blogUrl: string;
}

/** Same description rule as server/blog/index.ts `loadSite`. */
function describe(blogTitle: string, analysis: { brand?: string; niche?: string } | null | undefined): string {
  return analysis ? `${analysis.brand || blogTitle}: articles on ${analysis.niche}`.slice(0, 200) : "";
}

/** Loads a site plus its canonical blog base (via the blog's exported `canonicalBaseFor`). */
export async function loadSiteRecord(db: Db, env: Pick<Env, "BLOG_ROOT_DOMAIN">, siteId: string): Promise<SiteRecord | null> {
  const [row] = await db
    .select({ id: sites.id, slug: sites.slug, domain: sites.domain, blogTitle: sites.blogTitle, analysis: sites.analysisJson })
    .from(sites)
    .where(eq(sites.id, siteId))
    .limit(1);
  if (!row) return null;
  const active = await db
    .select({ hostname: domains.hostname, mode: domains.mode })
    .from(domains)
    .where(and(eq(domains.siteId, siteId), eq(domains.status, "active")));
  return {
    id: row.id,
    slug: row.slug,
    domain: normalizeDomain(row.domain),
    blogTitle: row.blogTitle,
    description: describe(row.blogTitle, row.analysis),
    blogUrl: canonicalBaseFor(env, row, active, null),
  };
}

export function serializeSite(s: SiteRecord): ApiSite {
  return { id: s.id, name: s.blogTitle, domain: s.domain, blogUrl: s.blogUrl, description: s.description, language: "en" };
}

export interface PostRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  keyword: string | null;
  blogType: string | null;
  publishedAt: Date | null;
  updatedAt: Date | null;
  createdAt?: Date | null;
  chars: number;
}

export interface FullPostRow extends PostRow {
  markdown: string;
  html: string;
  faq: unknown;
}

const iso = (d: Date | null | undefined, fallback: Date | null | undefined) => (d ?? fallback ?? new Date(0)).toISOString();

export const postUrl = (blogUrl: string, slug: string) => `${blogUrl}/${encodeURIComponent(slug)}`;

export function serializePostSummary(r: PostRow, blogUrl: string): ApiPostSummary {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    description: r.description ?? "",
    url: postUrl(blogUrl, r.slug),
    publishedAt: iso(r.publishedAt, r.createdAt ?? r.updatedAt),
    updatedAt: iso(r.updatedAt, r.publishedAt),
    readingMinutes: readingMinutesFromChars(Number(r.chars) || 0),
    keyword: r.keyword ?? null,
    type: r.blogType ?? null,
  };
}

function cleanFaq(v: unknown): { q: string; a: string }[] {
  if (!Array.isArray(v)) return [];
  const out: { q: string; a: string }[] = [];
  for (const item of v) {
    if (item && typeof item === "object" && typeof (item as { q?: unknown }).q === "string" && typeof (item as { a?: unknown }).a === "string") {
      out.push({ q: (item as { q: string }).q, a: (item as { a: string }).a });
    }
  }
  return out;
}

/** `html` is the sanitized HTML stored in D1 (server/markdown.ts); never raw model output. */
export function serializePost(r: FullPostRow, blogUrl: string): ApiPost {
  return { ...serializePostSummary(r, blogUrl), html: r.html, markdown: r.markdown, faq: cleanFaq(r.faq) };
}

const summaryCols = {
  id: posts.id,
  slug: posts.slug,
  title: posts.title,
  description: posts.description,
  keyword: posts.keyword,
  blogType: posts.blogType,
  publishedAt: posts.publishedAt,
  updatedAt: posts.updatedAt,
  createdAt: posts.createdAt,
  chars: sql<number>`length(${posts.markdown})`,
};

const fullCols = { ...summaryCols, markdown: posts.markdown, html: posts.html, faq: posts.faqJson };

const publishedOf = (siteId: string) => and(eq(posts.siteId, siteId), eq(posts.status, "published"));

/** Published posts, newest first. */
export async function listPublishedPosts(db: Db, siteId: string, page: number, limit: number): Promise<{ rows: PostRow[]; total: number }> {
  const [rows, [totalRow]] = await Promise.all([
    db
      .select(summaryCols)
      .from(posts)
      .where(publishedOf(siteId))
      .orderBy(desc(posts.publishedAt), desc(posts.id))
      .limit(limit)
      .offset((page - 1) * limit),
    db.select({ n: count() }).from(posts).where(publishedOf(siteId)),
  ]);
  return { rows, total: Number(totalRow?.n ?? 0) };
}

export async function getPublishedPost(db: Db, siteId: string, slug: string): Promise<FullPostRow | null> {
  const [row] = await db
    .select(fullCols)
    .from(posts)
    .where(and(publishedOf(siteId), eq(posts.slug, slug)))
    .limit(1);
  return row ?? null;
}

/** Any status (webhooks: unpublished posts still need id/slug/url). Always scoped by siteId. */
export async function getPostById(db: Db, siteId: string, postId: string): Promise<(FullPostRow & { status: string }) | null> {
  const [row] = await db
    .select({ ...fullCols, status: posts.status })
    .from(posts)
    .where(and(eq(posts.siteId, siteId), eq(posts.id, postId)))
    .limit(1);
  return row ?? null;
}

export async function getLatestPublishedPost(db: Db, siteId: string): Promise<FullPostRow | null> {
  const [row] = await db.select(fullCols).from(posts).where(publishedOf(siteId)).orderBy(desc(posts.publishedAt)).limit(1);
  return row ?? null;
}
