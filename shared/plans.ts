export type PlanId = "free" | "starter" | "growth" | "agency";

/**
 * Self-hosted edition: there are no plans. Every plan id (kept so stored rows and types stay valid)
 * maps to one "Self-hosted" plan with every feature on and limits high enough to never matter.
 */
export interface PlanLimits {
  id: PlanId;
  name: string;
  priceUsd: number;
  sites: number;
  /** Posts a month written with the server's default AI model. */
  postsPerMonth: number;
  /** Posts a month when the workspace uses its own AI key. */
  ownKeyPostsPerMonth: number;
  /** When true, a workspace must connect its own OpenAI-compatible endpoint before posts are written. */
  requiresOwnModel: boolean;
  /** "Made with AutoBlog" backlink on the customer blog. */
  showBadge: boolean;
  /** blog.theirsite.com via CNAME. */
  customDomain: boolean;
  /** theirsite.com/blog via the customer's proxy. */
  pathProxy: boolean;
  autopilot: boolean;
  /** Content API access: none, embed widget only (API keys, no webhooks), or full (keys + webhooks + CMS sync). */
  api: "none" | "embed" | "full";
  /** Team members including owners. */
  seats: number;
}

const UNLIMITED = 1_000_000;

function selfHosted(id: PlanId): PlanLimits {
  return {
    id,
    name: "Self-hosted",
    priceUsd: 0,
    sites: UNLIMITED,
    postsPerMonth: UNLIMITED,
    ownKeyPostsPerMonth: UNLIMITED,
    // Posts use the server's DEEPSEEK_API_KEY, or any OpenAI-compatible key a workspace connects in Settings.
    requiresOwnModel: false,
    showBadge: false,
    customDomain: true,
    pathProxy: true,
    autopilot: true,
    api: "full",
    seats: 1_000,
  };
}

export const PLANS: Record<PlanId, PlanLimits> = {
  free: selfHosted("free"),
  starter: selfHosted("starter"),
  growth: selfHosted("growth"),
  agency: selfHosted("agency"),
};

/** Limits for a stored plan id. Every id resolves to the self-hosted plan. */
export function planLimits(plan: string | null | undefined): PlanLimits {
  return plan && Object.hasOwn(PLANS, plan) ? PLANS[plan as PlanId] : PLANS.free;
}

/** Monthly post limit that applies right now. */
export function postLimitFor(plan: PlanLimits, hasOwnKey: boolean): number {
  return hasOwnKey ? Math.max(plan.ownKeyPostsPerMonth, plan.postsPerMonth) : plan.postsPerMonth;
}

/** Feature list for the self-hosted edition. */
export function planFeatures(_p: PlanLimits): string[] {
  return [
    "Unlimited websites and posts",
    "blog.yoursite.com or yoursite.com/blog",
    "Blog matched to your site's design",
    "Autopilot or approval",
    "API, webhooks and WordPress, Shopify, Webflow sync",
    "Unlimited team members",
    "No AutoBlog branding",
  ];
}

export const BRAND = { name: "AutoBlog", url: "https://autoblog.app" } as const;
