import type { AnalyzeResponse } from "../../../shared/analysis";

/** Shape the demo renders. Built from example presets or from a real scan. */
export interface DemoType {
  name: string;
  why: string;
  vol: string;
  titles: string[];
}
export interface DemoModel {
  domain: string;
  brand: string;
  niche: string;
  audience: string;
  tone: string;
  keywords: string[];
  pages: string[];
  cadence: string;
  types: DemoType[];
}

type PresetType = [name: string, why: string, vol: string, titles: string[]];
interface Preset {
  match: RegExp;
  niche: string;
  audience: string;
  tone: string;
  keywords: string[];
  pages: string[];
  cadence: string;
  types: PresetType[];
}

export const FAV_COLORS = ["#14215A", "#FF5B37", "#0C3A26", "#2B1766", "#B8860B", "#0E7C86", "#7A1F5C"];

const PRESETS: Preset[] = [
  {
    match: /coffee|brew|cafe|roast|espresso|tea/,
    niche: "Specialty coffee roaster, direct to consumer",
    audience: "Home brewers upgrading from supermarket beans",
    tone: "Warm, expert, a little nerdy",
    keywords: ["pour over ratio", "light vs dark roast", "best beans for espresso", "grind size chart", "coffee subscription", "aeropress recipe"],
    pages: ["/", "/shop", "/subscriptions", "/brew-guides", "/about", "/wholesale"],
    cadence: "2 posts / week",
    types: [
      ["How-to guides", "Your brew guides already rank. Build on them.", "2.9k", ["The 1:16 pour over ratio, explained with a kitchen scale", "How to dial in espresso at home in 5 shots", "AeroPress inverted method: our roaster's recipe"]],
      ["Comparisons", "Buyers compare before they subscribe.", "1.8k", ["Light vs dark roast: caffeine, flavor and what to buy", "Burr vs blade grinder for under $100"]],
      ["Listicles", "Gift-season traffic for your shop.", "3.4k", ["12 coffee gifts for people who own everything", "7 signs your beans are stale"]],
      ["Origin stories", "Turns product pages into reasons to buy.", "640", ["Meet the farm behind our Huila Pink Bourbon", "Why we only roast on Tuesdays"]],
    ],
  },
  {
    match: /vet|paw|pet|dog|cat|animal/,
    niche: "Local veterinary clinic",
    audience: "Pet owners nearby, often searching in a hurry",
    tone: "Calm, reassuring, clear",
    keywords: ["dog ate chocolate", "puppy vaccine schedule", "cat dental cleaning cost", "emergency vet near me", "flea prevention", "spay recovery"],
    pages: ["/", "/services", "/emergency", "/team", "/book", "/pricing"],
    cadence: "1 post / week",
    types: [
      ["Urgent answers", "High-intent searches that turn into bookings.", "4.1k", ["My dog ate chocolate: what to do in the next hour", "Is my cat's vomiting an emergency? A vet's checklist"]],
      ["How-to guides", "Builds trust before the first visit.", "2.2k", ["How to brush your dog's teeth without a fight", "Getting a nervous cat into the carrier"]],
      ["Cost explainers", "People check prices before calling.", "1.5k", ["What a cat dental cleaning costs in 2026", "Spay and neuter costs, and what is included"]],
      ["Checklists", "Seasonal reminders that bring clients back.", "1.1k", ["Puppy vaccine schedule for the first 16 weeks", "Summer heat safety checklist for dogs"]],
    ],
  },
  {
    match: /ledger|invoice|\.io$|app|soft|cloud|saas|data|\.ai$|dev/,
    niche: "B2B SaaS for invoicing and bookkeeping",
    audience: "Founders and ops leads at 5 to 50 person teams",
    tone: "Direct, practical, no jargon",
    keywords: ["late payment email", "invoice template", "net 30 meaning", "accrual vs cash accounting", "bookkeeping for startups", "quickbooks alternative"],
    pages: ["/", "/pricing", "/features", "/integrations", "/customers", "/docs"],
    cadence: "2 posts / week",
    types: [
      ["How-to guides", "Bottom-funnel searches your product solves.", "5.6k", ["How to write a late payment email that gets paid", "Reconciling card payouts in under 10 minutes"]],
      ["Comparisons", "Alternative searches convert best.", "3.9k", ["QuickBooks vs Xero vs {brand} for small teams", "Best invoicing software for agencies in 2026"]],
      ["Templates", "Free templates earn links and signups.", "8.2k", ["Free invoice template for freelancers", "Expense policy template for remote teams"]],
      ["Explainers", "Captures early-stage founders.", "2.4k", ["Accrual vs cash accounting: which one you need", "What net 30 means and when to offer it"]],
    ],
  },
  {
    match: /fit|gym|yoga|run|train|peak|health|pilates/,
    niche: "Boutique gym and online coaching",
    audience: "Busy adults restarting training after a break",
    tone: "Encouraging, no-nonsense",
    keywords: ["protein per day", "beginner gym routine", "how many rest days", "kettlebell workout", "home workout no equipment", "progressive overload"],
    pages: ["/", "/memberships", "/coaches", "/schedule", "/online", "/blog"],
    cadence: "2 posts / week",
    types: [
      ["Programs", "Plans people save and come back to.", "6.3k", ["A 3-day beginner routine you can finish in 45 minutes", "Your first 4 weeks of kettlebell training"]],
      ["Myth busting", "Shareable posts that build authority.", "1.7k", ["Do you really need a rest day every other day?", "Cardio before or after weights?"]],
      ["Nutrition basics", "High search volume, easy wins.", "9.1k", ["How much protein per day, by body weight", "5 high-protein breakfasts under 10 minutes"]],
      ["Member stories", "Turns visitors into trial signups.", "420", ["From zero pull-ups to five in 10 weeks"]],
    ],
  },
];

export function brandOf(d: string): string {
  return d
    .split(".")[0]
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function generic(d: string): Omit<Preset, "match"> {
  const l = brandOf(d).toLowerCase();
  return {
    niche: "Small business website",
    audience: "Local customers comparing options online",
    tone: "Friendly, straightforward",
    keywords: [l + " reviews", "best " + l + " near me", "how to choose a provider", "pricing guide", "before you buy", "common questions"],
    pages: ["/", "/services", "/about", "/contact", "/faq", "/reviews"],
    cadence: "1 post / week",
    types: [
      ["How-to guides", "Answers what customers email you about.", "1.2k", ["How to choose the right provider: a 7-point checklist", "What to prepare before your first visit to {brand}"]],
      ["Comparisons", "Shows up when buyers shortlist.", "900", ["{brand} vs doing it yourself: time and cost compared", "Which package fits you?"]],
      ["FAQs", "Turns support replies into search traffic.", "700", ["10 questions we get every week, answered", "What our pricing includes, line by line"]],
      ["Local guides", "Ranks for nearby searches.", "500", ["The neighborhood guide our team actually uses"]],
    ],
  };
}

/** Example data for the self-playing demo. */
export function exampleModel(d: string): DemoModel {
  const p = PRESETS.find((x) => x.match.test(d)) ?? generic(d);
  const brand = brandOf(d);
  const f = (s: string) => s.replace(/\{brand\}/g, brand);
  return {
    domain: d,
    brand,
    niche: p.niche,
    audience: p.audience,
    tone: p.tone,
    keywords: p.keywords,
    pages: p.pages,
    cadence: p.cadence,
    types: p.types.map(([name, why, vol, titles]) => ({ name, why, vol, titles: titles.map(f) })),
  };
}

function toPath(u: string): string {
  try {
    const url = new URL(u, "https://x.invalid");
    return url.pathname || "/";
  } catch {
    return u;
  }
}

/** Build the demo model from a real /api/analyze response. */
export function modelFromScan(r: AnalyzeResponse): DemoModel {
  const a = r.analysis;
  const pages = Array.from(new Set(r.pagesRead.map(toPath))).slice(0, 6);
  return {
    domain: r.domain,
    brand: a.brand,
    niche: a.niche,
    audience: a.audience,
    tone: a.tone,
    keywords: a.keywords,
    pages: pages.length ? pages : ["/"],
    cadence: a.cadence,
    types: a.blogTypes.map((t) => ({ name: t.type, why: t.why, vol: t.estMonthlySearches, titles: t.titles })),
  };
}

export function normalizeDomain(v: string): string | null {
  const s = v
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#\s]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : null;
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 56);
}

export function colorFor(d: string): string {
  let h = 0;
  for (const c of d) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return FAV_COLORS[h % FAV_COLORS.length];
}

/* ---------- hero drafts ---------- */
export interface Draft {
  site: string;
  title: string;
  kw: string;
  when: string;
  meta: string;
  /** Words wrapped in *stars get the highlighter. */
  paras: string[];
  notes: [string, string][];
}

export const DRAFTS: Draft[] = [
  {
    site: "northpaw.vet",
    title: "My dog ate chocolate: what to do in the next hour",
    kw: "dog ate chocolate",
    when: "Publishing Tue 09:00",
    meta: "Draft 3 · 1,240 words · 6 min read",
    paras: [
      "If your *dog *ate *chocolate, call us before you do anything else. Dark and baking chocolate carry the most theobromine, and a 10 kg dog can get sick from less than 60 grams.",
      "Write down the brand, how much is missing and the time. Our emergency line is open 24 hours, and the vet will ask for exactly those three things.",
    ],
    notes: [["Target keyword", "dog ate chocolate, about 4.1k searches a month"], ["Links to", "/emergency"], ["Voice", "Calm, second person"]],
  },
  {
    site: "brewlab.coffee",
    title: "The 1:16 pour over ratio, explained with a kitchen scale",
    kw: "pour over ratio",
    when: "Publishing Thu 07:30",
    meta: "Draft 7 · 980 words · 5 min read",
    paras: [
      "The *pour *over *ratio we use is 1:16. Put the dripper on the scale, add 20 grams of coffee and pour 320 grams of water. The rest is grind size and patience.",
      "Our Huila Pink Bourbon tastes best a touch coarser than table salt. Start there, then go finer if the cup tastes thin.",
    ],
    notes: [["Target keyword", "pour over ratio, about 2.9k searches a month"], ["Links to", "/shop/huila-pink-bourbon"], ["Format", "How-to, 4 steps"]],
  },
  {
    site: "ledgerly.io",
    title: "How to write a late payment email that gets paid",
    kw: "late payment email",
    when: "Publishing Mon 10:00",
    meta: "Draft 12 · 1,410 words · 7 min read",
    paras: [
      "Send the first *late *payment *email three days after the due date, not thirty. Keep it short: amount, invoice number and a pay link in the first line.",
      "In Ledgerly you can schedule all three reminders when you send the invoice, so nobody has to remember to chase.",
    ],
    notes: [["Target keyword", "late payment email, about 5.6k searches a month"], ["Includes", "3 copy-paste emails"], ["Links to", "/signup"]],
  },
];

/* ---------- write preview ---------- */
export type Block = { tag: "h3" | "h4" | "p" | "li"; text: string };

export function article(m: DemoModel, title: string): Block[] {
  const k = m.keywords;
  const aud = m.audience.charAt(0).toLowerCase() + m.audience.slice(1);
  return [
    { tag: "h3", text: title },
    { tag: "p", text: `Written for ${aud.replace(/\.$/, "")}. Short version first, then the details from the ${m.brand} team.` },
    { tag: "h4", text: "The short answer" },
    { tag: "p", text: `Start simple, change one thing at a time, and write down what you did. Most people stuck on ${k[0] ?? "this"} change three things at once and cannot tell which one helped.` },
    { tag: "h4", text: "Step by step" },
    { tag: "li", text: "Note where you are starting from, so you can compare later." },
    { tag: "li", text: "Use the baseline in this guide on your first try." },
    { tag: "li", text: "Adjust in small steps and keep notes. The pattern shows up fast." },
    { tag: "h4", text: "Mistakes we see every week" },
    { tag: "p", text: `Skipping the basics from our ${k[1] ?? k[0] ?? "getting started"} guide, and copying advice written for a different setup. Your situation matters more than any rule of thumb.` },
  ];
}

export const SCAN_MS = [312, 140, 1480, 620, 410, 380, 520, 290];

export function exampleScanRows(a: DemoModel): [string, string][] {
  const ideas = a.types.reduce((n, t) => n + t.titles.length, 0);
  return [
    ["Fetch homepage", "GET / · 200 · 182 KB"],
    ["Read sitemap.xml", a.pages.length * 9 + 7 + " URLs found"],
    ["Render key pages", a.pages.length + " pages, rendered like a real browser"],
    ["Detect niche and offer", a.niche],
    ["Profile the audience", a.audience],
    ["Match brand voice", a.tone],
    ["Find keyword gaps", a.keywords.length + " opportunities"],
    ["Draft topic plan", a.types.length + " post types · " + ideas + " ideas"],
  ];
}

export type SnipKey = "vercel" | "netlify" | "nginx" | "caddy";
export const SNIPS: { key: SnipKey; label: string }[] = [
  { key: "vercel", label: "Vercel" },
  { key: "netlify", label: "Netlify" },
  { key: "nginx", label: "Nginx" },
  { key: "caddy", label: "Caddy" },
];

export function snippetFor(k: SnipKey, domain: string): string {
  const h = domain.replace(/\./g, "-") + ".autoblog.app";
  if (k === "netlify") return `# _redirects\n/blog/*  https://${h}/blog/:splat  200!`;
  if (k === "nginx") return `location /blog/ {\n  proxy_pass https://${h}/blog/;\n  proxy_set_header Host ${h};\n  proxy_ssl_server_name on;\n}`;
  if (k === "caddy") return `${domain} {\n  handle /blog/* {\n    reverse_proxy https://${h} {\n      header_up Host ${h}\n    }\n  }\n}`;
  return `// vercel.json\n{\n  "rewrites": [{\n    "source": "/blog/:path*",\n    "destination": "https://${h}/blog/:path*"\n  }]\n}`;
}
