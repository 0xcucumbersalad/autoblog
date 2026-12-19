import { Link } from "react-router";
import type { Route } from "./+types/errors";
import { C, Callout, CodeBlock, DocTitle, H2, P, RefTable } from "~/components/docs/kit";

export const meta: Route.MetaFunction = () => [
  { title: "Errors · AutoBlog docs" },
  { name: "description", content: "Error codes, HTTP statuses and rate limit headers returned by the AutoBlog Content API, and what to do about each one." },
];

const errorBody = `{
  "error": {
    "code": "not_found",
    "message": "No published post with that slug."
  }
}`;

const retry = `async function getJson(url, key, attempt = 0) {
  const res = await fetch(url, { headers: { Authorization: \`Bearer \${key}\` } });
  if (res.status === 429 && attempt < 3) {
    const wait = Number(res.headers.get("Retry-After") ?? 1);
    await new Promise((r) => setTimeout(r, wait * 1000));
    return getJson(url, key, attempt + 1);
  }
  const body = await res.json();
  if (!res.ok) throw new Error(\`\${body.error.code}: \${body.error.message}\`);
  return body;
}`;

export default function Errors() {
  return (
    <>
      <DocTitle title="Errors" lead="When a request fails, the API returns an HTTP status and a JSON body with a machine-readable code and a message for people." />

      <H2 id="format">Error format</H2>
      <P>
        Every error has the same shape. Branch on <C>code</C>, which is stable. The <C>message</C> is for logs and may change wording.
      </P>
      <CodeBlock title="404 Not Found" lang="json" code={errorBody} />

      <H2 id="codes">Error codes</H2>
      <RefTable
        head={["Code", "Status", "Meaning", "What to do"]}
        rows={[
          ["invalid_request", "400", "A parameter is wrong, for example limit is 0 or above 50, or page isn’t a positive number.", "Fix the request. The message says what was wrong."],
          ["unauthorized", "401", "The key is missing, malformed, unknown, or has been revoked.", <span key="d">Check the key in Integrations. See <Link to="/docs/authentication">Authentication</Link>.</span>],
          ["forbidden_origin", "403", "The request came from a browser origin that isn’t on the key’s allowed list.", "Add the origin to the key, or call the API from your server."],
          ["not_found", "404", "No published post has that slug, or the path doesn’t exist.", "Check the slug. Unpublished posts return 404 too."],
          ["rate_limited", "429", "The key made more than 120 requests in a minute.", <span key="d">Wait for the seconds in <C>Retry-After</C>, then retry. Cache responses.</span>],
          ["internal", "500", "Something went wrong on our side.", "Retry with a short backoff. If it keeps happening, email hello@autoblog.app."],
        ]}
      />
      <P>
        A <C>304 Not Modified</C> isn’t an error. It means the <C>ETag</C> you sent still matches, so your cached copy is current. See{" "}
        <Link to="/docs/posts#caching">caching</Link>.
      </P>

      <H2 id="rate-limits">Rate limits</H2>
      <P>
        Each key can make 120 requests per minute, counted across all endpoints. When you go over, the API returns <C>429</C> with <C>rate_limited</C> and a{" "}
        <C>Retry-After</C> header: the number of seconds to wait before trying again.
      </P>
      <RefTable
        head={["Header", "On", "Value"]}
        rows={[
          ["Retry-After", "429 responses", "Seconds until you can send requests again."],
          ["Cache-Control", "200 responses", <C key="v">public, max-age=60</C>],
          ["ETag", "200 responses", <span key="v">Send it back as <C>If-None-Match</C> to get a 304.</span>],
        ]}
      />
      <CodeBlock title="Retry on 429" lang="js" code={retry} />
      <Callout title="Staying under the limit">
        Most sites never get close. If you render posts on every page view, cache the response on your server for a minute, or keep a copy of
        your posts in sync with <Link to="/docs/webhooks">webhooks</Link> and serve them from there.
      </Callout>
    </>
  );
}
