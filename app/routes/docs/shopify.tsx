import { Link } from "react-router";
import type { Route } from "./+types/shopify";
import { Callout, CodeBlock, DocTitle, H2, H3, P, ParamTable, Step, Steps, List } from "~/components/docs/kit";

export const meta: Route.MetaFunction = () => [
  { title: "Shopify · AutoBlog docs" },
  {
    name: "description",
    content: "Use AutoBlog with a Shopify store: a hosted blog on blog.yourstore.com, a theme section that lists recent posts, or syncing posts into Shopify's blog with webhooks.",
  },
];

const link = "text-ink underline underline-offset-4 hover:text-fg";

const MUTATION = `mutation CreateArticle($article: ArticleCreateInput!) {
  articleCreate(article: $article) {
    article { id handle }
    userErrors { field message }
  }
}`;

const VARIABLES = `{
  "article": {
    "blogId": "gid://shopify/Blog/123456789",
    "title": "<post.title>",
    "handle": "<post.slug>",
    "body": "<post.html>",
    "summary": "<post.description>",
    "author": { "name": "Your store" },
    "isPublished": true
  }
}`;

const REQUEST = `const res = await fetch(\`https://\${env.SHOPIFY_SHOP}.myshopify.com/admin/api/2025-01/graphql.json\`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Shopify-Access-Token": env.SHOPIFY_ADMIN_TOKEN,
  },
  body: JSON.stringify({ query: MUTATION, variables }),
});`;

export default function ShopifyGuide() {
  return (
    <>
      <DocTitle
        title="Shopify"
        lead="Three ways to use AutoBlog with a Shopify store. The hosted blog on a subdomain is the one we recommend; the other two put posts inside your theme."
      />

      <H2 id="hosted-blog">Option 1: hosted blog on blog.yourstore.com (recommended)</H2>
      <P>
        Shopify serves every path on your store domain itself and has no way to hand <code>yourstore.com/blog</code> to another server. App proxies only
        work under <code>/apps/</code> and are meant for apps, not whole blogs. So for a Shopify store the hosted blog goes on a subdomain.
      </P>
      <Steps>
        <Step title="Add the domain in AutoBlog">
          <P>In the dashboard, open your site, go to Domains, and enter <code>blog.yourstore.com</code>. You will get one CNAME record.</P>
        </Step>
        <Step title="Add the record">
          <P>
            If you bought your domain through Shopify, add it in Shopify admin → Settings → Domains → your domain → Manage → DNS settings. Otherwise add it at
            your registrar.
          </P>
        </Step>
        <Step title="Link to it">
          <P>In Online Store → Navigation, add a Blog item to your main menu that points to the subdomain.</P>
        </Step>
      </Steps>
      <P>
        Shopify's own blog at <code>/blogs/news</code> is not affected. If you do not use it, hide it from your navigation so visitors do not find two blogs.
      </P>

      <H2 id="theme-section">Option 2: theme section</H2>
      <P>
        A theme section that lists your latest posts on any page of your store, using the embed widget. Titles link to the full posts on your hosted blog.
        The section file is <code>integrations/shopify/autoblog-posts.liquid</code>.
      </P>
      <Steps>
        <Step title="Create a key">
          <P>
            In Dashboard → your site → Integrations, create an API key. Add <code>https://yourstore.com</code> and{" "}
            <code>https://yourstore.myshopify.com</code> to the allowed origins so the theme editor preview works too.
          </P>
        </Step>
        <Step title="Add the section file">
          <P>
            In Shopify admin, go to Online Store → Themes. On your theme, open the menu and choose Edit code. Under Sections, click Add a new section, name it{" "}
            <code>autoblog-posts</code>, replace the generated contents with the contents of <code>autoblog-posts.liquid</code>, and save.
          </P>
        </Step>
        <Step title="Add it to a page">
          <P>
            Click Customize on the theme. On the page you want, click Add section and choose AutoBlog posts. Fill in the settings below and save.
          </P>
        </Step>
      </Steps>
      <H3 id="section-settings">Section settings</H3>
      <ParamTable
        rows={[
          { name: "Heading", type: "text", description: "Shown above the list. Default From the blog." },
          { name: "AutoBlog API key", type: "ab_pk_...", required: true, description: "Your publishable key." },
          { name: "Number of posts", type: "1 to 12", description: "How many posts to show. Default 6." },
          { name: "Layout", type: "List | Grid", description: "A single column, or a grid of cards. Default List." },
          { name: "Colors", type: "Match theme | Light | Dark", description: "Match theme uses your theme's font and text color. Default Match theme." },
          { name: "Top and bottom padding", type: "range", description: "Space around the section, in pixels. Default 36." },
        ]}
      />
      <P>
        With Colors set to Match theme, the list uses your theme's font and text color. More about how the widget works is on the <Link className={link} to="/docs/embed">embed widget page</Link>.
      </P>
      <Callout title="Theme updates">
        <P>
          Sections added through Edit code belong to that copy of the theme. If you switch themes or install an updated version of your theme, add the
          section file again.
        </P>
      </Callout>

      <H2 id="native-blog">Option 3: sync into Shopify's blog (advanced)</H2>
      <P>
        Copy each post into a Shopify blog as an article when it is published or updated, so posts use your theme's article template and live under{" "}
        <code>/blogs/</code> on your store domain. This needs a custom app, a small server you run, and some comfort with the Shopify Admin API.
      </P>
      <Callout tone="warning" title="Before you choose this">
        <List>
          <li>You maintain the handler. If it goes down, posts stop arriving until it is back.</li>
          <li>
            Shopify article bodies go through Shopify's own editor rules. The HTML we send is plain and sanitized, but check a few posts after import.
          </li>
          <li>
            If the same posts are also live on your hosted blog, search engines see two copies. Use one or the other, or add a canonical tag in your article
            template that points to the hosted post.
          </li>
        </List>
      </Callout>

      <H3 id="custom-app">Create a custom app</H3>
      <Steps>
        <Step title="Create the app">
          <P>
            In Shopify admin, go to Settings → Apps → Develop apps. Depending on your store, you create the app there or Shopify sends you to its Dev
            Dashboard. Shopify changes this flow from time to time, so follow its current guide for custom apps if the screens differ.
          </P>
        </Step>
        <Step title="Set scopes">
          <P>
            Give the app the Admin API scopes <code>write_content</code> and <code>read_content</code>. Nothing else is needed.
          </P>
        </Step>
        <Step title="Install and get a token">
          <P>
            Install the app on your store and get its Admin API access token. Store it as a secret on the server that runs the handler, never in theme code.
          </P>
        </Step>
        <Step title="Find your blog id">
          <P>
            In Online Store → Blog posts → Manage blogs, open the blog. The number at the end of the address is the id; the GraphQL id is{" "}
            <code>gid://shopify/Blog/</code> followed by that number.
          </P>
        </Step>
      </Steps>

      <H3 id="handler">The handler</H3>
      <P>
        The example is in <code>integrations/shopify/webhook-to-articles.js</code>. It runs as a Cloudflare Worker or on Node. For each delivery it:
      </P>
      <List>
        <li>
          verifies the <code>AutoBlog-Signature</code> header (see the <Link className={link} to="/docs/webhooks">webhooks reference</Link>),
        </li>
        <li>looks for an existing article with the post's slug as its handle,</li>
        <li>
          calls <code>articleCreate</code> for a new post or <code>articleUpdate</code> for an existing one,
        </li>
        <li>
          on <code>post.unpublished</code>, sets the article to hidden.
        </li>
      </List>
      <CodeBlock title="articleCreate" lang="graphql" code={MUTATION} />
      <CodeBlock title="Variables" lang="json" code={VARIABLES} />
      <CodeBlock title="Request" lang="js" code={REQUEST} />

      <H3 id="connect">Connect the webhook</H3>
      <Steps>
        <Step title="Deploy">
          <P>
            Set <code>AUTOBLOG_WEBHOOK_SECRET</code>, <code>SHOPIFY_SHOP</code>, <code>SHOPIFY_ADMIN_TOKEN</code> and <code>SHOPIFY_BLOG_ID</code>, then
            deploy the handler to a public https URL.
          </P>
        </Step>
        <Step title="Add the webhook in AutoBlog">
          <P>
            In Dashboard → your site → Integrations → Webhooks, add the URL and select <code>post.published</code>, <code>post.updated</code> and{" "}
            <code>post.unpublished</code>. Copy the signing secret, including its <code>whsec_</code> prefix, into{" "}
            <code>AUTOBLOG_WEBHOOK_SECRET</code>.
          </P>
        </Step>
        <Step title="Backfill">
          <P>
            Webhooks cover changes from now on. For posts you already have, page through{" "}
            <Link className={link} to="/docs/posts">GET /api/v1/posts</Link> and run each through the same create logic.
          </P>
        </Step>
      </Steps>
    </>
  );
}
