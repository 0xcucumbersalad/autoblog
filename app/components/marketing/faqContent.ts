// Self-hosted edition FAQ (overlay of the hosted copy: no plans, prices or limits).
export interface FaqItem {
  id: string;
  q: string;
  a: string[];
}

export const FAQ: Record<string, FaqItem> = {
  how: {
    id: "how-it-works",
    q: "How does AutoBlog work?",
    a: [
      "You paste your website address. We read your homepage, your sitemap and a handful of key pages, then work out what you sell, who buys it and how you talk.",
      "From that we build a topic plan: the post formats that fit your business, the keywords people search for, and concrete titles. Once you have an account, AutoBlog writes the posts on the schedule you pick and publishes them to your blog.",
    ],
  },
  react: {
    id: "javascript-sites",
    q: "My site is built with React. Will the scan work?",
    a: [
      "Yes. If a plain request comes back with little text, we render the page like a real browser first, so React, Vue, Webflow and similar sites read correctly.",
    ],
  },
  whichAi: {
    id: "which-ai",
    q: "Which AI writes the posts?",
    a: [
      "Whichever model the person running this AutoBlog server configured as the default. A workspace can also connect its own model in Settings.",
      "Every post is grounded in text from your own pages. The outline, the draft and the SEO fields are separate steps, and you can edit any of them before a post goes live.",
    ],
  },
  byok: {
    id: "own-ai-provider",
    q: "Can I use my own AI provider?",
    a: [
      "Yes. Connect an API key from any provider that offers an OpenAI-compatible API, which covers most hosted model services and many self-hosted ones. The key is used only to write your posts, and it is stored encrypted.",
      "Your provider bills you directly for what the posts use. Remove the key at any time to go back to the server's default model.",
    ],
  },
  domain: {
    id: "own-domain",
    q: "Will the blog live on my own domain?",
    a: [
      "Yes. You can use a subdomain like blog.yourdomain.com: add one CNAME record where your domain is managed and the SSL certificate is issued for you.",
      "You can also serve it at yourdomain.com/blog. Your host forwards /blog to this server, and the dashboard gives you copy-paste rules for common setups like Vercel, Netlify, Nginx and Caddy. Search engines see the blog as part of your main site.",
    ],
  },
  schedule: {
    id: "scheduling",
    q: "How does scheduling work?",
    a: [
      "You pick the days, the time and your timezone, for example Tuesday and Thursday at 9:00. AutoBlog spreads your monthly posts across those slots.",
      "In approval mode, which is the default, each draft arrives about 48 hours before its slot. You get an email, you can edit it in the dashboard, and it publishes at the set time once you approve it. If you don't approve it in time, it stays a draft.",
      "In autopilot mode, drafts publish at their slot without waiting for you. You can switch modes any time.",
    ],
  },
  approval: {
    id: "approve-first",
    q: "Can I check posts before they go live?",
    a: [
      "Yes. Approval is on by default. Drafts land in your dashboard and your inbox, and nothing publishes until you approve it. Turn on autopilot when you trust it.",
    ],
  },
  seo: {
    id: "seo",
    q: "What does AutoBlog do for SEO?",
    a: [
      "Each post targets a keyword from your plan and gets its own title tag, meta description and clean URL. Where it fits, we add FAQ structured data and links to relevant pages on your site.",
      "The blog comes with an RSS feed and a sitemap.xml that updates when a post goes live. With the /blog setup, canonical URLs point at your main domain. Pages are served from a global edge network, so they load fast everywhere.",
      "We can't promise rankings. Results depend on your niche, your competition and how long the blog has been live.",
    ],
  },
  free: {
    id: "plans",
    q: "Are there plans or limits?",
    a: [
      "No. Self-hosted AutoBlog has no plans or limits: every feature is on, with no caps on sites, posts or team members, and no AutoBlog branding on your blog.",
      "You pay only for your own hosting and for the AI usage of whatever model you configure.",
    ],
  },
  cancel: {
    id: "export",
    q: "Can I take my posts with me?",
    a: [
      "Yes. You can export every post as Markdown from the dashboard at any time. You can also delete a site and its posts entirely.",
    ],
  },
  ownership: {
    id: "ownership",
    q: "Who owns the posts?",
    a: ["You do. Posts written for your site belong to you, and you can use them anywhere, including after you leave AutoBlog."],
  },
  accuracy: {
    id: "accuracy",
    q: "Is everything in a post accurate?",
    a: [
      "Not always. Posts are written by AI from your pages and general knowledge, and AI can get facts, prices or details wrong. That is why approval mode is the default.",
      "Read posts before they go live, especially anything about health, money, law or safety. You decide what gets published on your site.",
    ],
  },
};

/** Shown on the homepage. */
export const HOME_FAQ: FaqItem[] = [FAQ.domain, FAQ.whichAi, FAQ.byok, FAQ.approval, FAQ.react, FAQ.free];

/** Full /faq page, grouped. */
export const FAQ_GROUPS: { title: string; items: FaqItem[] }[] = [
  { title: "Getting started", items: [FAQ.how, FAQ.react, FAQ.whichAi, FAQ.byok] },
  { title: "Publishing", items: [FAQ.domain, FAQ.schedule, FAQ.approval, FAQ.seo] },
  { title: "Your content", items: [FAQ.free, FAQ.cancel, FAQ.ownership, FAQ.accuracy] },
];
