import { Link } from "react-router";
import type { Route } from "./+types/index";
import { C, Callout, CardGrid, CardLink, CodeBlock, CodeTabs, DocTitle, H2, List, P, Step, Steps } from "~/components/docs/kit";

export const meta: Route.MetaFunction = () => [
  { title: "Developer docs · AutoBlog" },
  {
    name: "description",
    content: "Show your AutoBlog posts on your own site. Use the embed widget, a CMS guide, or the read-only Content API with a site key.",
  },
];

const curl = `curl https://autoblog.app/api/v1/posts?limit=2 \\
  -H "Authorization: Bearer ab_pk_YOUR_KEY"`;

const js = `const res = await fetch("https://autoblog.app/api/v1/posts?limit=2", {
  headers: { Authorization: "Bearer ab_pk_YOUR_KEY" },
});
const { data, hasMore } = await res.json();`;

const response = `{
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
    },
    {
      "id": "pst_71b09e",
      "slug": "desk-height-chart",
      "title": "Desk height chart by body height",
      "description": "A simple table for sitting and standing heights.",
      "url": "https://blog.example.com/desk-height-chart",
      "publishedAt": "2026-12-08T09:00:00.000Z",
      "updatedAt": "2026-12-09T14:12:00.000Z",
      "readingMinutes": 4,
      "keyword": "desk height",
      "type": null
    }
  ],
  "page": 1,
  "limit": 2,
  "total": 14,
  "hasMore": true
}`;

export default function DocsIndex() {
  return (
    <>
      <DocTitle
        title="Developer docs"
        lead="AutoBlog publishes posts to your blog on a schedule. These docs cover how to show those posts somewhere else: on your main site, in your CMS, or in a frontend you build yourself."
      />

      <H2 id="what-its-for">What the Content API is for</H2>
      <P>
        The Content API is a read-only way to get the published posts of one site. It only returns content that is already public on your blog, so you can call it
        from a server or straight from the browser. People use it to:
      </P>
      <List>
        <li>Show the latest posts on their homepage or product pages.</li>
        <li>Copy posts into a CMS like WordPress, Webflow or Shopify, so they live next to the rest of the site.</li>
        <li>Build a custom blog frontend with their own design and routing.</li>
      </List>
      <P>
        If you need to react the moment a post goes live, add a <Link to="/docs/webhooks">webhook</Link> as well. It sends each published, updated or unpublished
        post to a URL you choose.
      </P>

      <H2 id="ways-to-integrate">Three ways to integrate</H2>
      <P>Pick the one that needs the least code for your site. All three use the same site key.</P>
      <CardGrid>
        <CardLink to="/docs/embed" title="Embed widget">
          Paste two lines of HTML and a list of your latest posts appears. No build step.
        </CardLink>
        <CardLink to="/docs/wordpress" title="CMS guides">
          Step-by-step setup for WordPress, Webflow and Shopify.
        </CardLink>
        <CardLink to="/docs/posts" title="Content API">
          Fetch posts as JSON and render them however you like.
        </CardLink>
        <CardLink to="/docs/webhooks" title="Webhooks">
          Get a signed request each time a post is published, updated or unpublished.
        </CardLink>
      </CardGrid>
      <P>
        Building a headless or single-page site? The <Link to="/docs/javascript">JavaScript guide</Link> shows a complete fetch-and-render example.
      </P>

      <H2 id="base-url">Base URL</H2>
      <P>All endpoints live under one base URL and only accept GET requests:</P>
      <CodeBlock title="Base URL" code="https://autoblog.app/api/v1" />
      <P>
        Every request needs a site key. Responses are JSON, wrapped in a <C>data</C> field. Errors come back as <C>{`{ "error": { "code", "message" } }`}</C>, listed on
        the <Link to="/docs/errors">errors page</Link>.
      </P>

      <H2 id="quick-start">Quick start</H2>
      <Steps>
        <Step title="Create a key">
          <P>
            In the dashboard, open your site and go to <strong className="font-medium text-fg">Integrations</strong>. Create a key. It starts with <C>ab_pk_</C> and
            only reads that one site. More on keys in <Link to="/docs/authentication">Authentication</Link>.
          </P>
        </Step>
        <Step title="Make a request">
          <P>Ask for your two newest posts. Replace the key with yours.</P>
          <CodeTabs
            tabs={[
              { label: "cURL", code: curl, lang: "bash" },
              { label: "JavaScript", code: js, lang: "js" },
            ]}
          />
        </Step>
        <Step title="Read the response">
          <P>
            Posts come newest first. <C>hasMore</C> tells you whether there is another page. To get the full HTML of a post, call{" "}
            <Link to="/docs/posts#get-post">GET /posts/:slug</Link> with its slug.
          </P>
          <CodeBlock title="Response" lang="json" code={response} />
        </Step>
      </Steps>

      <Callout title="Keys are safe in browser code">
        A site key can only read posts that are already public on your blog. If you put it in a web page, you can limit which origins may use it from the browser.
      </Callout>
    </>
  );
}
