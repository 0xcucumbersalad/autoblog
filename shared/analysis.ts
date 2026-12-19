import { z } from "zod";

/** Output of the site scan. Produced by server/ai, stored on sites.analysisJson, rendered by the funnel + dashboard. */
export const analysisSchema = z.object({
  brand: z.string(),
  niche: z.string(),
  audience: z.string(),
  tone: z.string(),
  keywords: z.array(z.string()).max(12),
  cadence: z.string().describe("Suggested posting cadence, e.g. '2 posts / week'"),
  blogTypes: z
    .array(
      z.object({
        type: z.string(),
        why: z.string(),
        estMonthlySearches: z.string().describe("Rough estimate like '2.9k'"),
        titles: z.array(z.string()).min(1).max(4),
      }),
    )
    .min(3)
    .max(6),
});
export type Analysis = z.infer<typeof analysisSchema>;

/** POST /api/analyze */
export const analyzeRequestSchema = z.object({
  url: z.string().min(3).max(300),
  turnstileToken: z.string().optional(),
});
export interface AnalyzeResponse {
  domain: string;
  pagesRead: string[];
  analysis: Analysis;
  /** KV key a signed-in user can claim during onboarding to create a site from this scan. */
  claimToken: string;
  /** Brand detected from the homepage (logo, colors, fonts, nav). Null when detection failed. */
  brand?: import("./theme").DetectedBrand | null;
}
