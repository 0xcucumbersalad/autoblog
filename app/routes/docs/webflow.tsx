import { Link } from "react-router";
import type { Route } from "./+types/webflow";
import { Callout, CodeBlock, DocTitle, H2, H3, P, ParamTable, Step, Steps, List } from "~/components/docs/kit";

export const meta: Route.MetaFunction = () => [
  { title: "Webflow · AutoBlog docs" },
  {
    name: "description",
    content: "Use AutoBlog with Webflow: a hosted blog on your subdomain or /blog, the embed widget in an Embed element, or syncing posts into a Webflow CMS collection with webhooks.",
  },
];

const link = "text-ink underline underline-offset-4 hover:text-fg";

const EMBED = `<div data-autoblog data-key="ab_pk_your_key_here" data-limit="6" data-layout="grid"></div>
<script src="https://autoblog.app/embed.js" async></script>`;

const HANDLER = `// Simplified from integrations/webflow/webhook-to-cms.js
// Env: AUTOBLOG_WEBHOOK_SECRET, WEBFLOW_TOKEN, WEBFLOW_COLLECTION_ID
const API = "https://api.webflow.com/v2";

export default {
  async fetch(request, env) {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

    const raw = await request.text();
    const ok = await verify(env.AUTOBLOG_WEBHOOK_SECRET, request.headers.get("AutoBlog-Signature"), raw);
    if (!ok) return new Response("Bad signature", { status: 401 });

    const { event, data: post } = JSON.parse(raw);
    const existing = await findBySlug(env, post.slug);

    if (event === "post.unpublished") {
      if (existing) await webflow(env, "PATCH", \`/items/\${existing.id}\`, { isArchived: true });
      return new Response("ok");
    }

    const item = {
      isArchived: false,
      isDraft: false,
      fieldData: {
        name: post.title,
        slug: post.slug,
        "post-body": post.html,
        "post-summary": post.description,
      },
    };

    if (existing) await webflow(env, "PATCH", \`/items/\${existing.id}\`, item);
    else await webflow(env, "POST", "/items", item);
    return new Response("ok");
  },
};

async function webflow(env, method, path, body) {
  const res = await fetch(\`\${API}/collections/\${env.WEBFLOW_COLLECTION_ID}\${path}\`, {
    method,
    headers: { Authorization: \`Bearer \${env.WEBFLOW_TOKEN}\`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(\`Webflow \${res.status}: \${await res.text()}\`);
  return res.json();
}

async function findBySlug(env, slug) {
  const { items } = await webflow(env, "GET", \`/items?slug=\${encodeURIComponent(slug)}\`);
  return items?.[0] ?? null;
}

async function verify(secret, header, raw) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(\`\${t}.\${raw}\`));
  const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");

  const given = parts.v1 ?? "";
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}`;

const NODE = `// Node 20+: the same handler works behind any server that gives you the raw body.
import { createServer } from "node:http";
import handler from "./webhook-to-cms.js";

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const request = new Request(\`http://localhost\${req.url}\`, {
    method: req.method,
    headers: req.headers,
    body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
  });
  const response = await handler.fetch(request, process.env);
  res.writeHead(response.status).end(await response.text());
}).listen(8787);`;

export default function WebflowGuide() {
  return (
    <>
      <DocTitle
        title="Webflow"
        lead="Three ways to use AutoBlog with a Webflow site, from a DNS record to a full sync into your CMS. Start with the hosted blog unless you need posts inside Webflow."
      />

      <H2 id="hosted-blog">Option 1: hosted blog (recommended)</H2>
      <H3>On a subdomain</H3>
      <P>
        Point <code>blog.yoursite.com</code> at your hosted blog. Nothing changes in your Webflow project, no paid site plan is needed for it, and your CMS
        item limits are not touched.
      </P>
      <Steps>
        <Step title="Add the domain in AutoBlog">
          <P>In the dashboard, open your site, go to Domains, and enter <code>blog.yoursite.com</code>. You will get one CNAME record.</P>
        </Step>
        <Step title="Add the record at your DNS provider">
          <P>
            Add it wherever your domain's DNS is managed (often your registrar). Webflow only manages the records for the domains you connect to Webflow, so
            the subdomain record goes next to those.
          </P>
        </Step>
        <Step title="Link to it from Webflow">
          <P>Add a Blog link to your navbar that points to the subdomain.</P>
        </Step>
      </Steps>

      <H3>At yoursite.com/blog</H3>
      <P>
        Serving the blog under a path means a reverse proxy has to send <code>/blog</code> requests to us and everything else to Webflow. Webflow cannot do
        that itself; it has no setting to proxy a path to another server. You need a proxy in front of Webflow, typically Cloudflare with a Worker on the{" "}
        <code>yoursite.com/blog*</code> route. The Domains page gives you the Worker code.
      </P>
      <List>
        <li>Your domain's DNS has to be on Cloudflare, proxied, with Webflow behind it. Webflow supports this, but SSL settings need care (use Full, not Flexible).</li>
        <li>Path mode needs the Growth plan or higher.</li>
        <li>It is one more system to look after. If you do not already use Cloudflare, the subdomain is simpler and works just as well for most sites.</li>
      </List>

      <H2 id="embed">Option 2: embed widget</H2>
      <P>
        Show your latest posts on any Webflow page. Titles link to the full posts on your hosted blog. Create a key in Dashboard → your site → Integrations
        and add your Webflow origins (both <code>https://yoursite.com</code> and <code>https://yoursite.webflow.io</code> if you preview on the staging
        domain).
      </P>
      <Callout title="Custom code needs a paid site plan">
        <P>Webflow only publishes custom code and Embed elements on sites with a paid site plan. On a free plan the widget will not appear on the live site.</P>
      </Callout>
      <Steps>
        <Step title="Add an Embed element">
          <P>In the Designer, open the Add panel, drag a Code Embed element where the list should go, and paste:</P>
          <CodeBlock title="Code Embed" lang="html" code={EMBED} />
        </Step>
        <Step title="Or split it across site settings">
          <P>
            If you use the widget on several pages, put the script line once in Site settings → Custom code → Footer code, and use an Embed element with
            only the div on each page.
          </P>
        </Step>
        <Step title="Publish">
          <P>The Designer does not run the script. Publish and open the live or staging site to see the list.</P>
        </Step>
      </Steps>
      <P>
        Layouts, theming and every attribute are on the <Link className={link} to="/docs/embed">embed widget page</Link>. With{" "}
        <code>data-theme="inherit"</code>, the widget picks up the font and text color of the element you place it in, so it matches your Webflow styles.
      </P>

      <H2 id="cms-sync">Option 3: sync into Webflow CMS</H2>
      <P>
        Copy each post into a Webflow CMS collection when it is published or updated. Posts then use your own collection template and live on your Webflow
        domain. This takes some setup and a small server you run, so pick it only if you need posts inside Webflow.
      </P>
      <Callout tone="warning" title="Trade-offs">
        <List>
          <li>You need a CMS or Business site plan and a place to run the handler (a Cloudflare Worker, or any Node server).</li>
          <li>Each post uses a CMS item; check your plan's item limit.</li>
          <li>
            If the posts are also live on your hosted blog, search engines see two copies. Either do not connect a domain to the hosted blog, or add a
            canonical tag in your collection template that points to the hosted post.
          </li>
        </List>
      </Callout>

      <H3 id="collection">Set up the collection</H3>
      <Steps>
        <Step title="Create a collection">
          <P>
            In the CMS panel, create a collection (for example Posts) with these fields. Webflow's built-in Blog Posts template already has them with the
            same slugs.
          </P>
        </Step>
        <Step title="Create a site token">
          <P>
            In Site settings → Apps and integrations → API access, generate a token with CMS read and write access. Copy it; it is shown once.
          </P>
        </Step>
        <Step title="Find the collection id">
          <P>Open the collection's settings in the CMS panel. The collection id is shown there.</P>
        </Step>
      </Steps>

      <H3 id="field-mapping">Field mapping</H3>
      <P>The example handler writes these fields. Change the keys if your field slugs differ.</P>
      <ParamTable
        rows={[
          { name: "name", type: "Plain text", required: true, description: "Post title (post.title)." },
          { name: "slug", type: "Slug", required: true, description: "Post slug (post.slug). Also used to find the item on later updates." },
          { name: "post-body", type: "Rich text", description: "Sanitized article HTML (post.html). Webflow converts it to its rich text format." },
          { name: "post-summary", type: "Plain text", description: "Meta description (post.description)." },
        ]}
      />
      <P>
        Other fields you might add: published date from <code>post.publishedAt</code>, reading time from <code>post.readingMinutes</code>, and the canonical
        URL from <code>post.url</code>.
      </P>

      <H3 id="handler">The handler</H3>
      <P>
        The full example is in <code>integrations/webflow/webhook-to-cms.js</code>. It verifies the <code>AutoBlog-Signature</code> header, then creates or
        updates the item with the Webflow Data API v2:
      </P>
      <List>
        <li>
          <code>POST https://api.webflow.com/v2/collections/{"{collection_id}"}/items</code> for a new post
        </li>
        <li>
          <code>PATCH https://api.webflow.com/v2/collections/{"{collection_id}"}/items/{"{item_id}"}</code> for an update
        </li>
        <li>Authorization: <code>Bearer</code> plus your site token</li>
      </List>
      <CodeBlock title="webhook-to-cms.js (Cloudflare Worker)" lang="js" code={HANDLER} />
      <P>To run it on Node instead, wrap it in a small server:</P>
      <CodeBlock title="server.js (Node)" lang="js" code={NODE} />
      <Callout title="Staged versus live items">
        <P>
          Items created through these endpoints are staged: they appear on the live site the next time you publish it. To make posts go live immediately,
          use the <code>/items/live</code> variants of the same endpoints, or publish the site from the API after each change.
        </P>
      </Callout>

      <H3 id="connect">Connect the webhook</H3>
      <Steps>
        <Step title="Deploy the handler">
          <P>
            Set <code>AUTOBLOG_WEBHOOK_SECRET</code>, <code>WEBFLOW_TOKEN</code> and <code>WEBFLOW_COLLECTION_ID</code> as secrets and deploy. The URL must be
            public and use https.
          </P>
        </Step>
        <Step title="Add it in AutoBlog">
          <P>
            In Dashboard → your site → Integrations → Webhooks, add the handler URL and select <code>post.published</code>, <code>post.updated</code> and{" "}
            <code>post.unpublished</code>. Copy the signing secret (shown once) into <code>AUTOBLOG_WEBHOOK_SECRET</code>. Use the
            whole value, including the <code>whsec_</code> prefix; it is the HMAC key as is.
          </P>
        </Step>
        <Step title="Backfill existing posts">
          <P>
            Webhooks only fire for changes from now on. To import posts you already have, page through{" "}
            <Link className={link} to="/docs/posts">GET /api/v1/posts</Link>, fetch each one by slug, and send it through the same create logic.
          </P>
        </Step>
      </Steps>
      <P>
        Failed deliveries are retried twice (after 30 seconds and 2 minutes). Return a 2xx only once the item is saved. Payload and signature details are in
        the <Link className={link} to="/docs/webhooks">webhooks reference</Link>.
      </P>
    </>
  );
}
