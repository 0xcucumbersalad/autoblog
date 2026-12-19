import { Link } from "react-router";
import type { Route } from "./+types/posts";
import { C, Callout, CodeBlock, CodeTabs, DocTitle, Endpoint, H2, H3, List, P, ParamTable } from "~/components/docs/kit";

export const meta: Route.MetaFunction = () => [
  { title: "Posts API · AutoBlog docs" },
  {
    name: "description",
    content: "Reference for GET /site, GET /posts and GET /posts/:slug in the AutoBlog Content API: parameters, response fields, pagination and caching.",
  },
];

const BASE = "https://autoblog.app/api/v1";

function samples(path: string) {
  return [
    { label: "cURL", lang: "bash", code: `curl "${BASE}${path}" \\\n  -H "Authorization: Bearer ab_pk_YOUR_KEY"` },
    {
      label: "JavaScript",
      lang: "js",
      code: `const res = await fetch("${BASE}${path}", {
  headers: { Authorization: "Bearer ab_pk_YOUR_KEY" },
});
if (!res.ok) throw new Error((await res.json()).error.message);
const body = await res.json();`,
    },
    {
      label: "PHP",
      lang: "php",
      code: `<?php
$ch = curl_init("${BASE}${path}");
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ["Authorization: Bearer ab_pk_YOUR_KEY"],
]);
$body = json_decode(curl_exec($ch), true);
curl_close($ch);`,
    },
  ];
}

const siteResponse = `{
  "data": {
    "id": "site_3kq9wz",
    "name": "Example Desks",
    "domain": "example.com",
    "blogUrl": "https://blog.example.com",
    "description": "Standing desks and home office furniture.",
    "language": "en"
  }
}`;

const listResponse = `{
  "data": [
    {
      "id": "pst_8f2c1a",
      "slug": "how-to-choose-a-standing-desk",
      "title": "How to choose a standing desk",
      "description": "Height range, motor, and the three measurements to take first.",
      "url": "https://blog.example.com/how-to-choose-a-standing-desk",
      "publishedAt": "2026-12-15T09:00:00.000Z",
      "updatedAt": "2026-12-15T09:00:00.000Z",
      "readingMinutes": 6,
      "keyword": "standing desk",
      "type": "guide"
    }
  ],
  "page": 1,
  "limit": 10,
  "total": 14,
  "hasMore": true
}`;

const postResponse = `{
  "data": {
    "id": "pst_8f2c1a",
    "slug": "how-to-choose-a-standing-desk",
    "title": "How to choose a standing desk",
    "description": "Height range, motor, and the three measurements to take first.",
    "url": "https://blog.example.com/how-to-choose-a-standing-desk",
    "publishedAt": "2026-12-15T09:00:00.000Z",
    "updatedAt": "2026-12-15T09:00:00.000Z",
    "readingMinutes": 6,
    "keyword": "standing desk",
    "type": "guide",
    "html": "<p>Most people buy a standing desk for the wrong reason…</p><h2>Measure first</h2>…",
    "markdown": "Most people buy a standing desk for the wrong reason…\\n\\n## Measure first\\n…",
    "faq": [
      { "q": "How tall should a standing desk go?", "a": "About elbow height when you stand, usually 95 to 120 cm." }
    ]
  }
}`;

const paginate = `async function allPosts(key) {
  const posts = [];
  let page = 1;
  while (true) {
    const res = await fetch(\`${BASE}/posts?page=\${page}&limit=50\`, {
      headers: { Authorization: \`Bearer \${key}\` },
    });
    const body = await res.json();
    posts.push(...body.data);
    if (!body.hasMore) return posts;
    page += 1;
  }
}`;

const etag = `# First request
curl -i "${BASE}/posts" -H "Authorization: Bearer ab_pk_YOUR_KEY"
# HTTP/2 200
# cache-control: public, max-age=60
# etag: "a1b2c3"

# Later: send the ETag back
curl -i "${BASE}/posts" \\
  -H "Authorization: Bearer ab_pk_YOUR_KEY" \\
  -H 'If-None-Match: "a1b2c3"'
# HTTP/2 304  (no body: your cached copy is still current)`;

const summaryFields = [
  { name: "id", type: "string", required: true, description: "Stable post id." },
  { name: "slug", type: "string", required: true, description: <>URL slug. Use it with <C>GET /posts/:slug</C>.</> },
  { name: "title", type: "string", required: true, description: "Post title." },
  { name: "description", type: "string", required: true, description: "Short summary, good for cards and meta descriptions." },
  {
    name: "url",
    type: "string",
    required: true,
    description: "Canonical absolute URL of the post on your blog.",
  },
  { name: "publishedAt", type: "string", required: true, description: "First publish time, ISO 8601 in UTC." },
  { name: "updatedAt", type: "string", required: true, description: "Last change, ISO 8601 in UTC." },
  { name: "readingMinutes", type: "number", required: true, description: "Estimated reading time in minutes." },
  { name: "keyword", type: "string | null", required: true, description: "The search keyword the post targets, if it has one." },
  { name: "type", type: "string | null", required: true, description: "The post type chosen when it was planned, if set." },
];

export default function Posts() {
  return (
    <>
      <DocTitle
        title="Posts"
        lead="Three read-only endpoints: the site itself, a paginated list of published posts, and one post with its full content."
      />
      <P>
        All requests go to <C>{BASE}</C> and need a site key (see <Link to="/docs/authentication">Authentication</Link>). Only published posts are returned. Drafts,
        scheduled and unpublished posts never appear.
      </P>

      <H2 id="get-site">Get the site</H2>
      <Endpoint method="GET" path="/api/v1/site">
        Returns the site the key belongs to. Useful to check that a key works and to link to the blog.
      </Endpoint>
      <CodeTabs tabs={samples("/site")} />
      <H3>Response</H3>
      <ParamTable
        rows={[
          { name: "id", type: "string", required: true, description: "Site id." },
          { name: "name", type: "string", required: true, description: "Site name as set in the dashboard." },
          { name: "domain", type: "string", required: true, description: <>Main domain, for example <C>example.com</C>.</> },
          { name: "blogUrl", type: "string", required: true, description: "Absolute URL of the blog home." },
          { name: "description", type: "string", required: true, description: "Short description of the site." },
          { name: "language", type: "string", required: true, description: <>Language code of the posts, for example <C>en</C>.</> },
        ]}
      />
      <CodeBlock title="200 OK" lang="json" code={siteResponse} />

      <H2 id="list-posts">List posts</H2>
      <Endpoint method="GET" path="/api/v1/posts">
        Returns published posts, newest first. Each item is a summary without the post body.
      </Endpoint>
      <H3>Query parameters</H3>
      <ParamTable
        rows={[
          { name: "page", type: "integer", description: <>Page number, starting at 1. Default <C>1</C>.</> },
          { name: "limit", type: "integer", description: <>Posts per page, 1 to 50. Default <C>10</C>.</> },
          { name: "key", type: "string", description: <>Site key, only if you can’t send the <C>Authorization</C> header.</> },
        ]}
      />
      <CodeTabs tabs={samples("/posts?page=1&limit=10")} />
      <H3>Response</H3>
      <ParamTable
        rows={[
          { name: "data", type: "PostSummary[]", required: true, description: "Posts on this page. Fields below." },
          { name: "page", type: "integer", required: true, description: "The page you asked for." },
          { name: "limit", type: "integer", required: true, description: "Page size used." },
          { name: "total", type: "integer", required: true, description: "Number of published posts in total." },
          { name: "hasMore", type: "boolean", required: true, description: "True when there is a next page." },
        ]}
      />
      <H3 id="post-summary">PostSummary fields</H3>
      <ParamTable rows={summaryFields} />
      <CodeBlock title="200 OK" lang="json" code={listResponse} />

      <H2 id="get-post">Get a post</H2>
      <Endpoint method="GET" path="/api/v1/posts/:slug">
        Returns one published post with its full content. Unknown or unpublished slugs return <C>404 not_found</C>.
      </Endpoint>
      <H3>Path parameters</H3>
      <ParamTable rows={[{ name: "slug", type: "string", required: true, description: <>The post’s <C>slug</C> from the list endpoint.</> }]} />
      <CodeTabs tabs={samples("/posts/how-to-choose-a-standing-desk")} />
      <H3>Response</H3>
      <P>
        A Post has every PostSummary field plus the content:
      </P>
      <ParamTable
        rows={[
          { name: "html", type: "string", required: true, description: "The post body as sanitized HTML, ready to insert into a page. No scripts or inline event handlers." },
          { name: "markdown", type: "string", required: true, description: "The same body as Markdown, for CMSs that store Markdown or for your own renderer." },
          {
            name: "faq",
            type: "{ q, a }[]",
            required: true,
            description: <>Question and answer pairs from the post. Can be empty. Good for an FAQ section or <C>FAQPage</C> structured data.</>,
          },
        ]}
      />
      <CodeBlock title="200 OK" lang="json" code={postResponse} />
      <Callout title="Styling the HTML">
        The HTML is plain markup (headings, paragraphs, lists, links, images), so it picks up your site’s typography. Wrap it in a container and style the
        elements inside it.
      </Callout>

      <H2 id="pagination">Pagination</H2>
      <P>
        Use <C>page</C> and <C>limit</C> to walk through the list, and stop when <C>hasMore</C> is false. Posts are ordered by publish date, newest first, so a post
        published while you page through can push items down by one. For a full sync, fetch with <C>limit=50</C> and de-duplicate by <C>id</C>.
      </P>
      <CodeBlock title="Fetch every post" lang="js" code={paginate} />

      <H2 id="caching">Caching and ETags</H2>
      <P>Every successful response includes:</P>
      <List>
        <li>
          <C>Cache-Control: public, max-age=60</C>, so browsers and CDNs can reuse it for a minute.
        </li>
        <li>
          An <C>ETag</C>. Send it back in <C>If-None-Match</C> and you get <C>304 Not Modified</C> with no body when nothing changed.
        </li>
      </List>
      <CodeBlock title="Conditional request" lang="bash" code={etag} />
      <P>
        Conditional requests are the cheapest way to poll for changes. If you’d rather not poll at all, use <Link to="/docs/webhooks">webhooks</Link>.
      </P>

      <H2 id="cors">CORS</H2>
      <P>
        The API answers <C>OPTIONS</C> preflight requests and allows <C>GET</C> with the <C>Authorization</C> and <C>Content-Type</C> headers.{" "}
        <C>Access-Control-Allow-Origin</C> is set to the request’s origin when the key has no allowed origins, or when the origin is on the key’s list.
      </P>
    </>
  );
}
