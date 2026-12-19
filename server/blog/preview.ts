// Owner: blog-templates agent. CONTRACT for the dashboard Appearance preview (iframe srcDoc).
// Uses the real template renderers with `preview: true` (in-blog links -> "#", external links open in a new tab).
import type { BlogTheme } from "../../shared/theme";
import { previewContext, renderIndex, renderPost, type PostFull, type PostSummary } from "./render";

export interface PreviewInput {
  theme: BlogTheme;
  blogTitle: string;
  siteDomain: string;
  siteSlug: string;
  showBadge: boolean;
  /** Real latest posts when available; sample posts are used to fill up to 6. */
  posts: { slug: string; title: string; description: string; publishedAt: string | null; readingMinutes: number }[];
  page: "index" | "post";
}

export const PREVIEW_POST_COUNT = 6;

const SAMPLE_POSTS: { title: string; description: string; readingMinutes: number }[] = [
  { title: "How we work", description: "A look at the way we plan, build and deliver, and what you can expect at each step.", readingMinutes: 5 },
  { title: "Questions customers ask most", description: "Straight answers to the questions that come up again and again, in one place.", readingMinutes: 6 },
  { title: "A beginner's guide to getting started", description: "Everything you need to know before your first order, explained in plain language.", readingMinutes: 7 },
  { title: "What to look for when choosing a provider", description: "The criteria that matter, the red flags to avoid, and how to compare options fairly.", readingMinutes: 8 },
  { title: "Five mistakes we see every week", description: "Common pitfalls that cost time and money, and the simple habits that prevent them.", readingMinutes: 4 },
  { title: "Behind the scenes with our team", description: "Meet the people behind the work and learn what a normal day looks like for us.", readingMinutes: 3 },
];

const SAMPLE_ARTICLE = `<p>Good writing on a blog should be easy to scan and pleasant to read. This sample article shows how headings, paragraphs, lists, quotes and tables look with your current appearance settings, so you can judge the typography before you publish.</p>
<h2>Why the details matter</h2>
<p>Readers decide within a few seconds whether a page is worth their time. Clear structure, comfortable line length and enough contrast make that decision easier. <a href="#">Links look like this</a>, and <strong>bold text</strong> stands out without shouting.</p>
<ul>
<li>Short paragraphs keep the page breathing.</li>
<li>Descriptive headings help people jump to what they need.</li>
<li>Lists break up steps and options.</li>
</ul>
<h3>A quick checklist</h3>
<ol>
<li>Pick a topic your customers actually ask about.</li>
<li>Answer the question in the first paragraph.</li>
<li>Add examples, then a clear next step.</li>
</ol>
<blockquote><p>The best articles answer one question really well, then point the reader to the next one.</p></blockquote>
<h2>Comparing the options</h2>
<table>
<thead><tr><th>Option</th><th>Best for</th><th>Typical time</th></tr></thead>
<tbody>
<tr><td>Starter</td><td>Trying things out</td><td>1 week</td></tr>
<tr><td>Standard</td><td>Most teams</td><td>2 to 3 weeks</td></tr>
<tr><td>Custom</td><td>Specific requirements</td><td>Varies</td></tr>
</tbody>
</table>
<p>That is all there is to it. Adjust the colours, fonts and layout until this page feels like the rest of your site.</p>`;

const SAMPLE_FAQ = [
  { q: "How long does it take to see results?", a: "Most sites see the first search traffic from new articles within a few weeks." },
  { q: "Can I change the look later?", a: "Yes. Appearance changes apply to every page of the blog straight away." },
];

const DAY = 86_400_000;

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

function toDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Provided posts first (cleaned), then samples, up to 6. */
export function previewPosts(input: Pick<PreviewInput, "posts">, now = Date.now()): PostSummary[] {
  const out: PostSummary[] = [];
  for (const p of Array.isArray(input.posts) ? input.posts : []) {
    if (out.length >= PREVIEW_POST_COUNT) break;
    const title = clip(p?.title, 200);
    if (!title) continue;
    out.push({
      slug: `post-${out.length + 1}`,
      title,
      description: clip(p?.description, 400),
      publishedAt: toDate(p?.publishedAt),
      readingMinutes: Math.min(Math.max(Math.round(Number(p?.readingMinutes)) || 1, 1), 999),
    });
  }
  const used = new Set(out.map((p) => p.title.toLowerCase()));
  // Sample dates continue weekly after the oldest real post (or from today).
  let last = out.reduce((min, p) => (p.publishedAt ? Math.min(min, p.publishedAt.getTime()) : min), now);
  for (const s of SAMPLE_POSTS) {
    if (out.length >= PREVIEW_POST_COUNT) break;
    if (used.has(s.title.toLowerCase())) continue;
    last -= 7 * DAY;
    out.push({ slug: `sample-${out.length + 1}`, title: s.title, description: s.description, publishedAt: new Date(last), readingMinutes: s.readingMinutes });
  }
  return out;
}

/** Full standalone HTML document of the blog with this theme. No scripts. Safe for <iframe srcdoc sandbox>. */
export function renderPreviewHtml(input: PreviewInput): string {
  const domain = clip(input.siteDomain, 253).replace(/^[a-z]+:\/\//i, "").replace(/[/?#\s].*$/, "").toLowerCase() || "example.com";
  const blogTitle = clip(input.blogTitle, 120) || `${input.theme?.logoText || domain} Blog`;
  const ctx = previewContext({
    siteSlug: clip(input.siteSlug, 100) || "preview",
    blogTitle,
    siteDomain: domain,
    theme: input.theme,
    showBadge: Boolean(input.showBadge),
    description: `Articles, guides and answers from ${input.theme?.logoText || domain}.`,
    preview: true,
  });
  const posts = previewPosts(input);
  let html: string;
  if (input.page === "post") {
    const [first, ...rest] = posts;
    const post: PostFull = {
      ...(first ?? { slug: "sample", title: "How we work", description: "", publishedAt: new Date(), readingMinutes: 5 }),
      description: first?.description || "A sample article to check how your blog's typography looks.",
      html: SAMPLE_ARTICLE,
      faq: SAMPLE_FAQ,
    };
    html = renderPost(ctx, post, rest);
  } else {
    html = renderIndex(ctx, posts, 1, false);
  }
  // Belt and braces: the renderers only emit JSON-LD scripts; srcdoc previews need none of them.
  return html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, "");
}
