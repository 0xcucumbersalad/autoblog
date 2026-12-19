// Owner: analyze-ai agent. CONTRACT: keep these exported signatures.
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { APICallError, generateText, NoObjectGeneratedError, Output, type LanguageModel } from "ai";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { analysisSchema, type Analysis } from "../../shared/analysis";
import { PLANS } from "../../shared/plans";
import { decryptSecret } from "../crypto";
import { getDb, schema } from "../db";
import { assertPublicHttpUrl, createSafeFetch, isSsrfError } from "../security/ssrf";
import { cleanMarkdown, clampText, normalizePaths, rewriteLinks, slugify } from "./postprocess";
import { ANALYZE_INSTRUCTIONS, analyzePrompt, ARTICLE_INSTRUCTIONS, articlePrompt, OUTLINE_INSTRUCTIONS, outlinePrompt, type SiteBrief } from "./prompts";

/** Free plan without a connected provider. Message is safe to show to the customer. */
export class ModelNotConfiguredError extends Error {
  constructor() {
    super("Connect your own AI provider in Settings to generate posts on the free plan.");
    this.name = "ModelNotConfiguredError";
  }
}

const BYOK_PROVIDER = "byok";

/** Customer-supplied endpoints: every request goes through the SSRF guard. */
function byokFetch(timeoutMs = 180_000): typeof fetch {
  return createSafeFetch({ timeoutMs, maxBytes: 8 * 1024 * 1024, maxRedirects: 2 });
}

function byokModel(config: { baseUrl: string; apiKey: string; model: string }, timeoutMs?: number): LanguageModel {
  const baseURL = assertPublicHttpUrl(config.baseUrl.trim()).toString().replace(/\/+$/, "");
  return createOpenAICompatible({ name: BYOK_PROVIDER, baseURL, apiKey: config.apiKey, fetch: byokFetch(timeoutMs) })(config.model.trim());
}

/** Platform model (paid plans, anonymous scans) or the org's own OpenAI-compatible model (free plan / BYOK). */
export async function getModelForOrg(env: Env, orgId: string): Promise<LanguageModel> {
  const db = getDb(env);
  const [org, cfg] = await Promise.all([
    db.select({ plan: schema.orgs.plan }).from(schema.orgs).where(eq(schema.orgs.id, orgId)).get(),
    db.select().from(schema.llmConfigs).where(eq(schema.llmConfigs.orgId, orgId)).get(),
  ]);
  if (!org) throw new Error("Organization not found");
  if (cfg) {
    const apiKey = await decryptSecret(env, cfg.apiKeyCiphertext, cfg.apiKeyIv);
    return byokModel({ baseUrl: cfg.baseUrl, apiKey, model: cfg.model });
  }
  if ((PLANS[org.plan] ?? PLANS.free).requiresOwnModel) throw new ModelNotConfiguredError();
  return getPlatformModel(env);
}

export function getPlatformModel(env: Env): LanguageModel {
  return createDeepSeek({ apiKey: env.DEEPSEEK_API_KEY })(env.PLATFORM_MODEL);
}

/** Tiny round-trip against a customer endpoint (settings page "Test connection"). Never throws. */
export async function testModelConnection(config: { baseUrl: string; apiKey: string; model: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    if (!config.model?.trim()) return { ok: false, error: "Enter a model name." };
    const model = byokModel(config, 15_000);
    const { text } = await generateText({
      model,
      prompt: "Reply with the single word OK.",
      maxOutputTokens: 64,
      maxRetries: 0,
      timeout: 15_000,
    });
    void text;
    return { ok: true };
  } catch (e) {
    return { ok: false, error: describeConnectionError(e) };
  }
}

function describeConnectionError(e: unknown): string {
  for (let cur: unknown = e, i = 0; cur && i < 5; cur = (cur as { cause?: unknown }).cause, i++) {
    if (isSsrfError(cur)) return "That base URL isn't allowed. Use a public https:// endpoint on the standard port.";
    if (APICallError.isInstance(cur)) {
      const s = cur.statusCode;
      if (s === 401 || s === 403) return "The endpoint rejected the API key.";
      if (s === 404) return "Endpoint or model not found. Check the base URL (it usually ends in /v1) and the model name.";
      if (s === 429) return "The provider is rate limiting this key. Try again shortly.";
      if (s && s >= 500) return `The provider returned an error (${s}). Try again later.`;
      if (s) return `The provider returned an error (${s}).`;
    }
    const name = (cur as { name?: string }).name;
    if (name === "TimeoutError" || name === "AbortError") return "The endpoint didn't respond within 15 seconds.";
  }
  return "Couldn't reach the endpoint. Check the base URL, API key and model name.";
}

export interface SitePage {
  path: string;
  title: string;
  text: string;
}

// ---------------------------------------------------------------------------
// Structured output helper
// ---------------------------------------------------------------------------

/** DeepSeek: skip the reasoning phase for latency-sensitive calls. Ignored by other providers. */
const FAST = { deepseek: { thinking: { type: "disabled" } } } as const;

function isByok(model: LanguageModel): boolean {
  return typeof model === "object" && model !== null && "provider" in model && String(model.provider).startsWith(BYOK_PROVIDER);
}

async function generateStructured<T>(
  model: LanguageModel,
  outSchema: z.ZodType<T>,
  opts: { instructions: string; prompt: string; timeoutMs: number; fast?: boolean; maxOutputTokens?: number },
): Promise<T> {
  // Generic OpenAI-compatible endpoints only get JSON mode (no schema), so spell the schema out.
  const instructions = isByok(model)
    ? `${opts.instructions}\n\nRespond with a single JSON object (no prose, no code fences) matching this JSON Schema:\n${JSON.stringify(z.toJSONSchema(outSchema))}`
    : opts.instructions;
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { output } = await generateText({
        model,
        instructions,
        prompt: opts.prompt,
        output: Output.object({ schema: outSchema }),
        timeout: opts.timeoutMs,
        maxRetries: 2,
        maxOutputTokens: opts.maxOutputTokens ?? 4000,
        ...(opts.fast ? { providerOptions: FAST } : {}),
      });
      return output as T;
    } catch (e) {
      lastError = e;
      if (!NoObjectGeneratedError.isInstance(e)) throw e; // only re-ask on malformed/invalid JSON
    }
  }
  throw lastError;
}

// ---------------------------------------------------------------------------
// analyzeSite
// ---------------------------------------------------------------------------

/** Generation schema: same shape as analysisSchema but without hard count limits (enforced after). */
const analysisDraftSchema = z.object({
  brand: z.string(),
  niche: z.string(),
  audience: z.string(),
  tone: z.string(),
  keywords: z.array(z.string()).describe("6-12 search phrases"),
  cadence: z.string().describe("Suggested posting cadence, e.g. '2 posts / week'"),
  blogTypes: z
    .array(
      z.object({
        type: z.string(),
        why: z.string(),
        estMonthlySearches: z.string().describe("Rough estimate like '2.9k'"),
        titles: z.array(z.string()).describe("2-4 specific article titles"),
      }),
    )
    .describe("3-6 blog formats"),
});

export async function analyzeSite(model: LanguageModel, input: { domain: string; pages: SitePage[] }): Promise<Analysis> {
  const draft = await generateStructured(model, analysisDraftSchema, {
    instructions: ANALYZE_INSTRUCTIONS,
    prompt: analyzePrompt(input.domain, input.pages),
    timeoutMs: 60_000,
    fast: true,
  });
  const clean = (s: string, max = 300) => clampText(s, max);
  return analysisSchema.parse({
    brand: clean(draft.brand, 80) || input.domain,
    niche: clean(draft.niche),
    audience: clean(draft.audience),
    tone: clean(draft.tone),
    keywords: [...new Set(draft.keywords.map((k) => clean(k, 80).toLowerCase()).filter(Boolean))].slice(0, 12),
    cadence: clean(draft.cadence, 60),
    blogTypes: draft.blogTypes
      .map((b) => ({
        type: clean(b.type, 60),
        why: clean(b.why),
        estMonthlySearches: clean(b.estMonthlySearches, 20),
        titles: b.titles.map((t) => clean(t, 140)).filter(Boolean).slice(0, 4),
      }))
      .filter((b) => b.type && b.titles.length > 0)
      .slice(0, 6),
  });
}

// ---------------------------------------------------------------------------
// writePost
// ---------------------------------------------------------------------------

export interface PostDraft {
  title: string;
  slug: string;
  description: string;
  markdown: string;
  faq: { q: string; a: string }[];
}

const outlineSchema = z.object({
  keyword: z.string(),
  seoTitle: z.string().describe("max 60 characters"),
  metaDescription: z.string().describe("120-155 characters"),
  slug: z.string().describe("kebab-case ascii, max 60 characters"),
  sections: z.array(z.object({ h2: z.string(), points: z.array(z.string()) })).describe("4-7 sections"),
  internalLinks: z.array(z.object({ path: z.string(), anchor: z.string() })).describe("2-4 links, paths from the allowed list only"),
  faq: z.array(z.object({ q: z.string(), a: z.string() })).describe("3-5 question/answer pairs"),
});

export async function writePost(
  model: LanguageModel,
  input: { site: { domain: string; blogTitle: string; analysis: Analysis; pages: string[] }; topic: { title: string; blogType: string; keyword: string | null } },
): Promise<PostDraft> {
  const { site, topic } = input;
  const paths = normalizePaths(site.pages);
  const brief: SiteBrief = { domain: site.domain, blogTitle: site.blogTitle, analysis: site.analysis, paths };

  // Step 1: outline + SEO metadata (structured).
  const outline = await generateStructured(model, outlineSchema, {
    instructions: OUTLINE_INSTRUCTIONS,
    prompt: outlinePrompt(brief, topic),
    timeoutMs: 120_000,
  });
  const allowed = new Set(paths);
  const internalLinks = outline.internalLinks
    .map((l) => ({ path: normalizePaths([l.path])[0] ?? "", anchor: l.anchor.trim() }))
    .filter((l) => l.anchor && allowed.has(l.path))
    .slice(0, 4);
  const sections = outline.sections.filter((s) => s.h2.trim()).slice(0, 8);
  if (sections.length === 0) throw new Error("Outline had no sections");

  // Step 2: full article (plain markdown).
  const { text } = await generateText({
    model,
    instructions: ARTICLE_INSTRUCTIONS,
    prompt: articlePrompt(brief, topic, { keyword: outline.keyword, seoTitle: outline.seoTitle, sections, internalLinks }),
    timeout: 240_000,
    maxRetries: 2,
    maxOutputTokens: 12_000,
  });
  const markdown = rewriteLinks(cleanMarkdown(text), site.domain, paths, 4);
  if (markdown.split(/\s+/).length < 300) throw new Error("Article came back too short");

  const title = clampText(outline.seoTitle.trim() || topic.title, 60);
  const faq = outline.faq
    .map((f) => ({ q: clampText(f.q, 200), a: clampText(f.a, 600) }))
    .filter((f) => f.q && f.a)
    .slice(0, 5);
  return {
    title,
    slug: slugify(outline.slug.trim() || title),
    description: clampText(outline.metaDescription.trim() || firstSentence(markdown), 155),
    markdown,
    faq,
  };
}

function firstSentence(md: string): string {
  const para = md.split(/\n{2,}/).find((p) => p.trim() && !p.startsWith("#") && !/^[-*\d]/.test(p.trim())) ?? "";
  return para.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "");
}
