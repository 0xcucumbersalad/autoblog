import { Link } from "react-router";
import type { Route } from "./+types/javascript";
import { Callout, CodeBlock, CodeTabs, DocTitle, H2, H3, P, Step, Steps, List } from "~/components/docs/kit";

export const meta: Route.MetaFunction = () => [
  { title: "JavaScript and headless · AutoBlog docs" },
  {
    name: "description",
    content: "Fetch AutoBlog posts from any JavaScript framework: plain fetch, Next.js, React Router and Astro examples, rendering post HTML, pages by slug, and revalidating with webhooks.",
  },
];

const link = "text-ink underline underline-offset-4 hover:text-fg";

const ENV = `# .env (server only)
AUTOBLOG_KEY=ab_pk_your_key_here`;

const CLIENT = `// lib/autoblog.js
const API = "https://autoblog.app/api/v1";

async function get(path) {
  const res = await fetch(API + path, {
    headers: { Authorization: \`Bearer \${process.env.AUTOBLOG_KEY}\` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(\`AutoBlog \${res.status}: \${body?.error?.message ?? res.statusText}\`);
  }
  return res.json();
}

/** One page of post summaries, newest first. */
export async function listPosts(page = 1, limit = 10) {
  return get(\`/posts?page=\${page}&limit=\${limit}\`); // { data, page, limit, total, hasMore }
}

/** A full post, or null if the slug does not exist. */
export async function getPost(slug) {
  const body = await get(\`/posts/\${encodeURIComponent(slug)}\`);
  return body?.data ?? null; // { id, slug, title, description, url, html, markdown, faq, ... }
}

/** Every published post, following hasMore. */
export async function allPosts() {
  const out = [];
  for (let page = 1; ; page++) {
    const body = await get(\`/posts?page=\${page}&limit=50\`);
    out.push(...body.data);
    if (!body.hasMore) return out;
  }
}`;

const PLAIN = `const res = await fetch("https://autoblog.app/api/v1/posts?limit=5", {
  headers: { Authorization: "Bearer ab_pk_your_key_here" },
});
const { data: posts } = await res.json();

for (const post of posts) {
  console.log(post.title, post.url, post.publishedAt);
}`;

const NEXT_LIST = `// app/blog/page.tsx
const API = "https://autoblog.app/api/v1";

export const revalidate = 300; // rebuild at most every 5 minutes, or sooner via the webhook below

export default async function Blog() {
  const res = await fetch(\`\${API}/posts?limit=20\`, {
    headers: { Authorization: \`Bearer \${process.env.AUTOBLOG_KEY}\` },
  });
  const { data: posts } = await res.json();

  return (
    <ul>
      {posts.map((p) => (
        <li key={p.id}>
          <a href={\`/blog/\${p.slug}\`}>{p.title}</a>
          <p>{p.description}</p>
        </li>
      ))}
    </ul>
  );
}`;

const NEXT_POST = `// app/blog/[slug]/page.tsx
import { notFound } from "next/navigation";

const API = "https://autoblog.app/api/v1";
export const revalidate = 300;

async function getPost(slug: string) {
  const res = await fetch(\`\${API}/posts/\${encodeURIComponent(slug)}\`, {
    headers: { Authorization: \`Bearer \${process.env.AUTOBLOG_KEY}\` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(\`AutoBlog \${res.status}\`);
  return (await res.json()).data;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const post = await getPost((await params).slug);
  if (!post) return {};
  return { title: post.title, description: post.description, alternates: { canonical: post.url } };
}

export default async function Post({ params }: { params: Promise<{ slug: string }> }) {
  const post = await getPost((await params).slug);
  if (!post) notFound();
  return (
    <article>
      <h1>{post.title}</h1>
      <div dangerouslySetInnerHTML={{ __html: post.html }} />
    </article>
  );
}`;

const RR = `// app/routes/blog.$slug.tsx
import type { Route } from "./+types/blog.$slug";

const API = "https://autoblog.app/api/v1";

export async function loader({ params }: Route.LoaderArgs) {
  const res = await fetch(\`\${API}/posts/\${encodeURIComponent(params.slug)}\`, {
    headers: { Authorization: \`Bearer \${process.env.AUTOBLOG_KEY}\` },
  });
  if (res.status === 404) throw new Response("Not found", { status: 404 });
  if (!res.ok) throw new Error(\`AutoBlog \${res.status}\`);
  const { data: post } = await res.json();
  return { post };
}

export function headers() {
  // Let your CDN cache the page; the webhook handler purges it on change.
  return { "Cache-Control": "public, max-age=60, s-maxage=3600" };
}

export function meta({ data }: Route.MetaArgs) {
  if (!data) return [];
  return [
    { title: data.post.title },
    { name: "description", content: data.post.description },
    { tagName: "link", rel: "canonical", href: data.post.url },
  ];
}

export default function Post({ loaderData }: Route.ComponentProps) {
  const { post } = loaderData;
  return (
    <article>
      <h1>{post.title}</h1>
      <div dangerouslySetInnerHTML={{ __html: post.html }} />
    </article>
  );
}`;

const ASTRO = `---
// src/pages/blog/[slug].astro (static build)
const API = "https://autoblog.app/api/v1";
const headers = { Authorization: \`Bearer \${import.meta.env.AUTOBLOG_KEY}\` };

export async function getStaticPaths() {
  const API = "https://autoblog.app/api/v1";
  const headers = { Authorization: \`Bearer \${import.meta.env.AUTOBLOG_KEY}\` };
  const paths = [];
  for (let page = 1; ; page++) {
    const body = await fetch(\`\${API}/posts?page=\${page}&limit=50\`, { headers }).then((r) => r.json());
    paths.push(...body.data.map((p) => ({ params: { slug: p.slug } })));
    if (!body.hasMore) return paths;
  }
}

const { slug } = Astro.params;
const { data: post } = await fetch(\`\${API}/posts/\${slug}\`, { headers }).then((r) => r.json());
---
<html lang="en">
  <head>
    <title>{post.title}</title>
    <meta name="description" content={post.description} />
    <link rel="canonical" href={post.url} />
  </head>
  <body>
    <article>
      <h1>{post.title}</h1>
      <Fragment set:html={post.html} />
    </article>
  </body>
</html>`;

const REVALIDATE_NEXT = `// app/api/autoblog-webhook/route.ts
import { revalidatePath } from "next/cache";
import { createHmac, timingSafeEqual } from "node:crypto";

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verify(process.env.AUTOBLOG_WEBHOOK_SECRET!, req.headers.get("AutoBlog-Signature"), raw)) {
    return new Response("Bad signature", { status: 401 });
  }
  const { data } = JSON.parse(raw);
  revalidatePath("/blog");
  revalidatePath(\`/blog/\${data.slug}\`);
  return new Response("ok");
}

function verify(secret: string, header: string | null, raw: string) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const expected = createHmac("sha256", secret).update(\`\${t}.\${raw}\`).digest("hex");
  const given = String(parts.v1 ?? "");
  return given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}`;

export default function JavaScriptGuide() {
  return (
    <>
      <DocTitle
        title="JavaScript and headless"
        lead="Fetch your posts from the Content API and render them in your own site, with your own templates. Works with any framework that can make an HTTP request."
      />

      <H2 id="before-you-start">Before you start</H2>
      <List>
        <li>
          Create a key in Dashboard → your site → Integrations. All requests go to <code>https://autoblog.app/api/v1</code>. The full reference is on the{" "}
          <Link className={link} to="/docs/posts">posts</Link> and <Link className={link} to="/docs/authentication">authentication</Link> pages.
        </li>
        <li>
          If you only need a list of recent posts on a page, the <Link className={link} to="/docs/embed">embed widget</Link> is less work.
        </li>
      </List>
      <Callout title="Keep the key in an environment variable">
        <P>
          Keys are publishable: they only read posts that are already public, so one leaking is not a security incident. Still, fetch on the server and keep
          the key in an environment variable. It stays out of your repository, you can rotate it without a code change, and your pages render with the
          content already in the HTML, which is better for search engines and for the rate limit.
        </P>
      </Callout>
      <CodeBlock title=".env" code={ENV} />

      <H2 id="plain-fetch">Plain fetch</H2>
      <P>Any runtime with fetch works: Node 18 and later, Deno, Bun, Workers, and browsers.</P>
      <CodeBlock title="fetch" lang="js" code={PLAIN} />
      <P>
        A small helper you can copy into any project. It handles errors, missing posts, and pagination with <code>hasMore</code>.
      </P>
      <CodeBlock title="lib/autoblog.js" lang="js" code={CLIENT} />

      <H2 id="frameworks">Framework examples</H2>
      <P>
        Each example fetches on the server, renders the post HTML, and sets the canonical URL. Adjust the paths to match your routing.
      </P>
      <H3>Next.js (App Router)</H3>
      <CodeTabs
        tabs={[
          { label: "Post list", lang: "tsx", code: NEXT_LIST },
          { label: "Post page", lang: "tsx", code: NEXT_POST },
        ]}
      />
      <H3>React Router (framework mode)</H3>
      <CodeBlock title="app/routes/blog.$slug.tsx" lang="tsx" code={RR} />
      <P>
        On Cloudflare Workers, read the key from the <code>env</code> binding instead of <code>process.env</code>.
      </P>
      <H3>Astro</H3>
      <CodeBlock title="src/pages/blog/[slug].astro" lang="astro" code={ASTRO} />
      <P>
        A static build fetches every post once, at build time. New posts appear after the next build; see{" "}
        <a className={link} href="#revalidation">revalidation</a> to trigger builds automatically.
      </P>

      <H2 id="rendering-html">Rendering post HTML</H2>
      <P>
        Each post has an <code>html</code> field. It is generated from the post's markdown and sanitized on our side: no scripts, no inline event handlers, no
        iframes or styles. It contains plain elements such as headings, paragraphs, lists, links, images, tables, blockquotes and code, with no classes for
        layout, so your own CSS decides how it looks. Headings start at h2; the title is yours to render as the h1.
      </P>
      <List>
        <li>
          In React, render it with <code>dangerouslySetInnerHTML</code>. In Astro, use <code>set:html</code>. In Vue, <code>v-html</code>.
        </li>
        <li>
          If your security policy requires sanitizing all third-party HTML yourself, run it through your sanitizer too. It does no harm.
        </li>
        <li>
          Prefer your own renderer? Use the <code>markdown</code> field instead and render it with the library you already use.
        </li>
        <li>
          The <code>faq</code> field is a list of <code>{"{ q, a }"}</code> pairs. Render it as a section and, if you like, add FAQPage structured data.
        </li>
      </List>

      <H2 id="pages-by-slug">Building pages by slug</H2>
      <P>
        Slugs are unique within a site, so <code>/blog/[slug]</code> routes map one to one onto{" "}
        <code>GET /api/v1/posts/:slug</code>.
      </P>
      <List>
        <li>
          Return your framework's 404 when the API returns 404. That also covers posts that were unpublished.
        </li>
        <li>
          For static builds, list every slug by paging through <code>GET /api/v1/posts?limit=50</code> until <code>hasMore</code> is false.
        </li>
        <li>
          Use <code>publishedAt</code> and <code>updatedAt</code> for dates and sitemaps. Both are ISO 8601 strings.
        </li>
      </List>
      <Callout tone="warning" title="Canonical URLs and duplicate content">
        <P>
          Every post also lives on your hosted blog, and <code>post.url</code> is its address there. If you render posts on your own site and the hosted blog
          is also reachable, set the canonical tag to <code>post.url</code> (as in the examples), or stop using the hosted blog and point canonical at your own
          page. Two indexable copies without a canonical compete with each other.
        </P>
      </Callout>

      <H2 id="revalidation">Revalidation with webhooks</H2>
      <P>
        Caching is what keeps your site fast and inside the rate limit of 120 requests a minute per key. Webhooks let you cache for a long time and still
        show changes within seconds.
      </P>
      <Steps>
        <Step title="Cache by default">
          <P>
            Use a time-based fallback: ISR with <code>revalidate</code> in Next.js, <code>s-maxage</code> on your CDN, or a scheduled rebuild for static sites.
            API responses also carry an <code>ETag</code>, so repeat requests with <code>If-None-Match</code> return a cheap 304 when nothing changed.
          </P>
        </Step>
        <Step title="Add a webhook endpoint">
          <P>
            Create a route that verifies the <code>AutoBlog-Signature</code> header and then clears the affected pages: the post's own page and your list
            pages. On static hosts, call your host's build hook instead.
          </P>
        </Step>
        <Step title="Register it">
          <P>
            In Dashboard → your site → Integrations → Webhooks, add the URL with <code>post.published</code>, <code>post.updated</code> and{" "}
            <code>post.unpublished</code>, and store the signing secret in <code>AUTOBLOG_WEBHOOK_SECRET</code>. The HMAC key is the
            whole secret, including the <code>whsec_</code> prefix.
          </P>
        </Step>
      </Steps>
      <CodeBlock title="app/api/autoblog-webhook/route.ts (Next.js)" lang="ts" code={REVALIDATE_NEXT} />
      <P>
        Every event includes <code>data.slug</code>, including <code>post.unpublished</code>, so the same handler covers all three. Signature details and retry
        behaviour are in the <Link className={link} to="/docs/webhooks">webhooks reference</Link>.
      </P>

      <H2 id="errors">Errors</H2>
      <P>
        Errors come back as <code>{'{ "error": { "code", "message" } }'}</code>. The ones you will most likely meet: 401 for a missing or revoked key, 404 for an
        unknown slug, and 429 when you go over the rate limit, with a <code>Retry-After</code> header. The full list is on the{" "}
        <Link className={link} to="/docs/errors">errors page</Link>.
      </P>
    </>
  );
}
