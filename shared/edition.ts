/**
 * Which build this is. Set with the EDITION var in wrangler.jsonc.
 * - cloud: the hosted SaaS (pricing, billing, plan limits). Default.
 * - oss:   self-hosted open-source edition. No billing, no plan limits, no badge.
 * - demo:  public showcase. Marketing pages, docs and sample blogs only. No accounts, no scans, no AI calls.
 */
export type Edition = "cloud" | "oss" | "demo";

export function editionOf(value: unknown): Edition {
  return value === "oss" || value === "demo" ? value : "cloud";
}

/** Public source repository (shown in the demo and OSS editions). */
export const SOURCE_REPO = "https://github.com/0xcucumbersalad/autoblog";
