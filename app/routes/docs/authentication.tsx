import { Link } from "react-router";
import type { Route } from "./+types/authentication";
import { C, Callout, CodeBlock, CodeTabs, DocTitle, H2, List, P, RefTable } from "~/components/docs/kit";

export const meta: Route.MetaFunction = () => [
  { title: "Authentication · AutoBlog docs" },
  {
    name: "description",
    content: "Create a site key for the AutoBlog Content API, send it as a Bearer header or a key query parameter, limit browser origins, and revoke it.",
  },
];

export default function Authentication() {
  return (
    <>
      <DocTitle title="Authentication" lead="Every Content API request carries a site key. A key reads the published posts of one site and nothing else." />

      <H2 id="key-format">Key format</H2>
      <P>
        Keys start with <C>ab_pk_</C> followed by 32 letters and digits:
      </P>
      <CodeBlock title="Example key" code="ab_pk_4fT9qL2mXa7RkW0bZc3NdP8sVy1HuE6J" />
      <P>Each key is:</P>
      <List>
        <li>Scoped to one site. A key for one site can never read another.</li>
        <li>Read-only. There is no endpoint that changes content.</li>
        <li>Revocable. You can turn it off at any time from the dashboard.</li>
      </List>

      <H2 id="create-a-key">Create a key</H2>
      <P>
        In the dashboard, open the site, then <strong className="font-medium text-fg">Integrations</strong>, and create a key. Copy it into the place that will call the API: the embed
        snippet, your CMS plugin settings, or an environment variable.
      </P>

      <H2 id="sending-the-key">Sending the key</H2>
      <P>
        Send the key in the <C>Authorization</C> header as a Bearer token. This is the preferred way, because the key stays out of URLs and server logs.
      </P>
      <CodeTabs
        tabs={[
          { label: "cURL", lang: "bash", code: `curl https://autoblog.app/api/v1/site \\\n  -H "Authorization: Bearer ab_pk_YOUR_KEY"` },
          {
            label: "JavaScript",
            lang: "js",
            code: `const res = await fetch("https://autoblog.app/api/v1/site", {\n  headers: { Authorization: "Bearer ab_pk_YOUR_KEY" },\n});`,
          },
        ]}
      />
      <P>
        When a client can’t set headers, such as a script tag embed or some no-code tools, pass the key as the <C>key</C> query parameter instead.
        The embed widget does this for you.
      </P>
      <CodeBlock title="Query parameter" code="https://autoblog.app/api/v1/posts?key=ab_pk_YOUR_KEY&limit=5" />
      <P>
        A missing, unknown or revoked key returns <C>401 unauthorized</C>.
      </P>

      <H2 id="browser-use">Using keys in the browser</H2>
      <P>
        Site keys are publishable. They can only read posts that anyone can already read on your blog, so it is fine for them to appear in front-end code, the
        embed snippet, or a theme file.
      </P>
      <P>
        To stop other websites from using your key from their pages, add allowed origins to the key in <strong className="font-medium text-fg">Integrations</strong>,
        for example <C>https://example.com</C> and <C>https://www.example.com</C>. Then:
      </P>
      <List>
        <li>Browser requests from a listed origin work as usual.</li>
        <li>
          Browser requests from any other origin get <C>403 forbidden_origin</C>.
        </li>
        <li>With no origins listed, the key works from any origin.</li>
      </List>
      <Callout title="Origins are a browser control">
        Allowed origins rely on the <C>Origin</C> header that browsers send. They keep other sites from embedding your posts with your key, but a server can still
        call the API with it. That is expected: the key only exposes content that is already public.
      </Callout>

      <H2 id="revoking">Revoking a key</H2>
      <P>
        Revoke a key in <strong className="font-medium text-fg">Integrations</strong>. It stops working right away and every request with it returns{" "}
        <C>401 unauthorized</C>. Revoking can’t be undone, so create the replacement key and deploy it first, then revoke the old one.
      </P>

      <H2 id="rate-limits">Rate limits</H2>
      <P>Each key can make 120 requests per minute. Past that, the API answers with:</P>
      <RefTable
        head={["Status", "Code", "Header"]}
        rows={[["429", <C key="c">rate_limited</C>, <span key="h">
          <C>Retry-After</C>: seconds to wait before the next request
        </span>]]}
      />
      <P>
        Responses are cacheable for 60 seconds and support <C>ETag</C>, so caching on your side keeps you well under the limit. See{" "}
        <Link to="/docs/posts#caching">caching</Link> and <Link to="/docs/errors">errors</Link>.
      </P>
    </>
  );
}
