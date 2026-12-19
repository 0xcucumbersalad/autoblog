import { Link } from "react-router";
import type { Route } from "./+types/embed";
import { Callout, CodeBlock, CodeTabs, DocTitle, H2, H3, P, ParamTable, Step, Steps, List } from "~/components/docs/kit";

export const meta: Route.MetaFunction = () => [
  { title: "Embed widget · AutoBlog docs" },
  {
    name: "description",
    content: "Show your latest AutoBlog posts on any page with a two-line snippet: attributes, layouts, theming, single-page apps, allowed origins and troubleshooting.",
  },
];

const link = "text-ink underline underline-offset-4 hover:text-fg";

const SNIPPET = `<div data-autoblog data-key="ab_pk_your_key_here"></div>
<script src="https://autoblog.app/embed.js" async></script>`;

const FULL = `<div
  data-autoblog
  data-key="ab_pk_your_key_here"
  data-limit="6"
  data-layout="grid"
  data-show="date,readingTime"
  data-theme="inherit"
></div>
<script src="https://autoblog.app/embed.js" async></script>`;

const TWO = `<!-- Sidebar: three titles, no extras -->
<div data-autoblog data-key="ab_pk_your_key_here" data-limit="3" data-show=""></div>

<!-- Main column: a grid of nine -->
<div data-autoblog data-key="ab_pk_your_key_here" data-limit="9" data-layout="grid"></div>

<!-- Load the script once per page -->
<script src="https://autoblog.app/embed.js" async></script>`;

const SPA_REACT = `import { useEffect } from "react";

declare global {
  interface Window { AutoBlog?: { render: () => void } }
}

export function LatestPosts() {
  useEffect(() => {
    // The script may still be loading on first render; it scans the page itself when it arrives.
    window.AutoBlog?.render();
  }, []);

  return <div data-autoblog data-key="ab_pk_your_key_here" data-limit="4" />;
}`;

const SPA_VUE = `<script setup>
import { onMounted } from "vue";
onMounted(() => window.AutoBlog?.render());
</script>

<template>
  <div data-autoblog data-key="ab_pk_your_key_here" data-limit="4"></div>
</template>`;

const SPA_PLAIN = `// After your router swaps in new content:
router.on("navigate", () => {
  window.AutoBlog?.render();
});`;

const CSP = `Content-Security-Policy:
  script-src 'self' https://autoblog.app;
  connect-src 'self' https://autoblog.app;`;

export default function EmbedGuide() {
  return (
    <>
      <DocTitle
        title="Embed widget"
        lead="Show a list of your latest posts on any page of your site. Paste two lines of HTML; the widget fetches published posts and links each one to its page on your blog."
      />

      <H2 id="quick-start">Quick start</H2>
      <Steps>
        <Step title="Create a key">
          <P>
            In the dashboard, open your site, then Integrations, and create an API key. Keys start with <code>ab_pk_</code>, can only read posts that are
            already public, and are safe to put in page HTML.
          </P>
        </Step>
        <Step title="Add your site's origin">
          <P>
            On the same screen, add the origins where the widget will run, for example <code>https://www.example.com</code>. This is optional but
            recommended. See <a className={link} href="#allowed-origins">allowed origins</a>.
          </P>
        </Step>
        <Step title="Paste the snippet">
          <P>Put the div where the list should appear and the script anywhere on the page, usually before the closing body tag.</P>
          <CodeBlock title="HTML" lang="html" code={SNIPPET} />
        </Step>
      </Steps>
      <P>That is the whole setup. Every attribute other than the key has a default.</P>

      <H2 id="attributes">Attributes</H2>
      <P>Set these on the element that has <code>data-autoblog</code>.</P>
      <ParamTable
        rows={[
          { name: "data-key", type: "string", required: true, description: "Your publishable key, ab_pk_ followed by 32 characters." },
          { name: "data-limit", type: "number", description: "How many posts to show, 1 to 24. Default 6." },
          { name: "data-layout", type: "list | grid", description: "A single column of posts, or a responsive grid of cards. Default list." },
          {
            name: "data-show",
            type: "comma list",
            description: (
              <>
                Which details to show under each title: <code>date</code>, <code>description</code>, <code>readingTime</code>. Default is all three.
                Leave it empty to show titles only.
              </>
            ),
          },
          {
            name: "data-theme",
            type: "inherit | light | dark",
            description: "inherit uses your page's font and text color. light and dark use fixed colors. Default inherit.",
          },
          { name: "data-api", type: "URL", description: "Overrides the API base URL. Only useful for testing; leave it out in production." },
        ]}
      />
      <CodeBlock title="Every attribute set" lang="html" code={FULL} />

      <H2 id="layouts">Layouts</H2>
      <H3>List</H3>
      <P>
        One post per row: title, then the details you chose with <code>data-show</code>. Works in narrow spaces such as sidebars and footers.
      </P>
      <H3>Grid</H3>
      <P>
        Cards that reflow to fit the width of the container: one column on phones, more on wider screens. Use it in a main content area with room to
        spare.
      </P>
      <H3>Several widgets on one page</H3>
      <P>You can place as many widgets as you like. Load the script once; it finds every element with <code>data-autoblog</code>.</P>
      <CodeBlock title="HTML" lang="html" code={TWO} />

      <H2 id="theming">Theming</H2>
      <P>
        The widget renders inside a shadow root, so your site's CSS does not reach in and its CSS does not leak out. It will not change the rest of your
        page, and your page's styles will not break it.
      </P>
      <List>
        <li>
          <strong className="text-fg">inherit</strong> (default) takes the font family and text color from the element you place it in. Set those on a
          wrapper if you want something different from the rest of the page. Secondary text and borders are derived from that color.
        </li>
        <li>
          <strong className="text-fg">light</strong> uses dark text on a transparent background, for light pages that do not set colors in a way the widget
          can inherit.
        </li>
        <li>
          <strong className="text-fg">dark</strong> uses light text, for dark sections.
        </li>
      </List>
      <P>
        Because of the shadow root, you cannot restyle individual parts of the widget with your own selectors. If you need full control over markup, fetch
        posts from the <Link className={link} to="/docs/javascript">Content API</Link> and render them yourself.
      </P>

      <H2 id="single-page-apps">Single-page apps</H2>
      <P>
        The script scans the page once when it loads. In React, Vue, Svelte and other client-side apps, the widget element may be added later, after a
        route change. Call <code>window.AutoBlog.render()</code> after the element is in the page and the script will pick up any new widgets. Widgets
        that already rendered are left alone.
      </P>
      <CodeTabs
        tabs={[
          { label: "React", lang: "tsx", code: SPA_REACT },
          { label: "Vue", lang: "vue", code: SPA_VUE },
          { label: "Any router", lang: "js", code: SPA_PLAIN },
        ]}
      />
      <P>Add the script tag once in your HTML template, not inside a component that mounts on every page.</P>

      <H2 id="allowed-origins">Allowed origins</H2>
      <P>
        Your key can only read posts that are already public on your blog, so it is fine for it to appear in page source. Still, you can stop other sites
        from using it in their pages by listing the origins that may call the API from a browser. Manage the list in Dashboard → your site → Integrations.
      </P>
      <List>
        <li>An origin is scheme plus host plus optional port, with no path: <code>https://www.example.com</code>.</li>
        <li>
          <code>https://example.com</code> and <code>https://www.example.com</code> are different origins. Add both if your site answers on both.
        </li>
        <li>
          Add <code>http://localhost:3000</code> (or your port) while you develop, and remove it later if you prefer.
        </li>
        <li>If the list is empty, any origin may use the key.</li>
      </List>
      <Callout title="What the origin list does not do">
        <P>
          Browsers send the Origin header and enforce the result. A script running on a server can send any Origin it likes, so the list limits use in
          other people's web pages but does not make the key secret. If a key ends up somewhere you do not want, revoke it and create a new one.
        </P>
      </Callout>

      <H2 id="seo">Search engines</H2>
      <P>
        The list is built in the browser, so the post titles are not part of your page's HTML. Search engines that run JavaScript may still see them, but
        do not count on it. This matters less than it sounds: each post has its own page on your blog, and that is the page that gets indexed. If you want
        the list itself in your HTML, fetch posts on your server with the <Link className={link} to="/docs/javascript">Content API</Link>.
      </P>

      <H2 id="troubleshooting">Troubleshooting</H2>
      <H3>Blocked by a Content Security Policy</H3>
      <P>
        If your browser console mentions a Content Security Policy, your site only allows scripts and requests from listed hosts. Add{" "}
        <code>https://autoblog.app</code> to both <code>script-src</code> (to load the script) and <code>connect-src</code> (to fetch posts).
      </P>
      <CodeBlock title="Response header" code={CSP} />
      <H3>Nothing renders</H3>
      <List>
        <li>
          Check the key. It must start with <code>ab_pk_</code>, belong to the site whose posts you want, and not be revoked. A wrong key returns 401 in the
          network tab.
        </li>
        <li>
          Check the origin list. A 403 with <code>forbidden_origin</code> means the page's origin is not on it. Compare it character by character,
          including <code>www</code> and <code>https</code>.
        </li>
        <li>
          Check that the site has published posts. The widget only shows posts that are live on your blog, not drafts or scheduled ones.
        </li>
        <li>
          In a single-page app, call <code>window.AutoBlog.render()</code> after the element is added. See{" "}
          <a className={link} href="#single-page-apps">single-page apps</a>.
        </li>
      </List>
      <H3>Posts look out of date</H3>
      <P>Responses can be cached for up to 60 seconds. A post you just published will show up within a minute.</P>
      <H3>Some visitors see nothing on a busy page</H3>
      <P>
        Each key allows 120 requests a minute. Browser caching keeps most page views from making a new request, but a very busy page can still go over and
        get 429 responses. If that happens, fetch posts on your server and cache them there; see the{" "}
        <Link className={link} to="/docs/javascript">JavaScript guide</Link>.
      </P>
    </>
  );
}
