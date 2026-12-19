// Owner: admin agent. Pure helpers for the platform admin panel (unit tested in test/admin). No runtime imports.
import { PLANS, type PlanId } from "../../shared/plans";

export const ORGS_PAGE_SIZE = 25;
export const PLAN_IDS = Object.keys(PLANS) as PlanId[];
export const RETRY_LEAD_MS = 10 * 60 * 1000;

/** "A@x.com, ,b@y.com " -> ["a@x.com", "b@y.com"]. */
export function parseAdminEmails(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Case-insensitive, trimmed match against the comma-separated ADMIN_EMAILS var. Empty email never matches. */
export function isAdminEmail(env: { ADMIN_EMAILS?: string | null }, email: string | null | undefined): boolean {
  const needle = (email ?? "").trim().toLowerCase();
  if (!needle) return false;
  return parseAdminEmails(env.ADMIN_EMAILS).includes(needle);
}

/**
 * Admin access needs the email on ADMIN_EMAILS AND verified. Email/password sign-up doesn't verify addresses, so without
 * this anyone could register an admin address that has no account yet (or was deleted) and get the cross-tenant panel.
 */
export function isAdminUser(env: { ADMIN_EMAILS?: string | null }, user: { email?: string | null; emailVerified?: boolean | null } | null | undefined): boolean {
  return Boolean(user && user.emailVerified === true && isAdminEmail(env, user.email));
}

export function isPlanId(v: unknown): v is PlanId {
  return typeof v === "string" && (PLAN_IDS as string[]).includes(v);
}

/** Estimated MRR in USD from per-plan org counts. Free and unknown plans contribute nothing. */
export function estimateMrr(counts: { plan: string; n: number }[]): number {
  let total = 0;
  for (const { plan, n } of counts) {
    if (isPlanId(plan)) total += PLANS[plan].priceUsd * Math.max(0, Number(n) || 0);
  }
  return total;
}

/** 1-based page from a search param; garbage, negatives and fractions fall back sensibly. */
export function parsePage(v: string | null | undefined): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 100_000) : 1;
}

export function pageCount(total: number, pageSize = ORGS_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / pageSize));
}

export function pageOffset(page: number, pageSize = ORGS_PAGE_SIZE): number {
  return (Math.max(1, page) - 1) * pageSize;
}

/** Escapes LIKE wildcards (use with `escape '\'`) and wraps in %…%. Returns null for an empty query. */
export function likePattern(q: string | null | undefined): string | null {
  const t = (q ?? "").trim().toLowerCase().slice(0, 200);
  if (!t) return null;
  return `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** A retried slot needs time to draft: push publish time to now + 10 min when it's earlier than that. */
export function retryPublishAt(publishAt: number, now: number): number {
  return publishAt < now + RETRY_LEAD_MS ? now + RETRY_LEAD_MS : publishAt;
}

