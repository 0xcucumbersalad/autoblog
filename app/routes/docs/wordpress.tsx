import { Link } from "react-router";
import type { Route } from "./+types/wordpress";
import { Callout, CodeBlock, DocTitle, H2, H3, P, ParamTable, Step, Steps, List, RefTable } from "~/components/docs/kit";

export const meta: Route.MetaFunction = () => [
  { title: "WordPress · AutoBlog docs" },
  {
    name: "description",
    content: "Three ways to use AutoBlog with WordPress: a hosted blog on your subdomain, the embed widget in a block, or the AutoBlog Sync plugin that imports posts.",
  },
];

const link = "text-ink underline underline-offset-4 hover:text-fg";

const EMBED = `<div data-autoblog data-key="ab_pk_your_key_here" data-limit="6" data-layout="grid"></div>
<script src="https://autoblog.app/embed.js" async></script>`;

const SHORTCODE = `[autoblog_posts limit="6" layout="grid"]`;

const WEBHOOK_URL = `https://yoursite.com/wp-json/autoblog/v1/webhook`;

export default function WordPressGuide() {
  return (
    <>
      <DocTitle
        title="WordPress"
        lead="There are three ways to use AutoBlog with a WordPress site. Most people should start with the first one; it needs no code and no plugin."
      />

      <H2 id="options">Pick an option</H2>
      <RefTable
        head={["Option", "Setup", "Where posts live", "Good for"]}
        rows={[
          ["Hosted blog on blog.yoursite.com", "One DNS record", "On AutoBlog, under your domain", "Most sites. Recommended."],
          ["Embed widget", "Paste two lines", "On your hosted blog; the widget lists them", "Showing recent posts on your home page or sidebar"],
          ["AutoBlog Sync plugin", "Install a plugin, add a webhook", "Copied into WordPress as regular posts", "Sites that want posts in their WordPress theme and admin"],
        ]}
      />
      <P>You can combine the first two. Be careful combining the first and third; see duplicate content below.</P>

      <H2 id="hosted-blog">Option 1: hosted blog on a subdomain</H2>
      <P>
        Your posts are already published on a blog we host. Point a subdomain such as <code>blog.yoursite.com</code> at it and it becomes part of your
        site. Nothing is installed in WordPress, there is nothing to update, and WordPress plugins cannot conflict with it.
      </P>
      <Steps>
        <Step title="Open Domains">
          <P>In the dashboard, open your site and go to Domains.</P>
        </Step>
        <Step title="Add your subdomain">
          <P>Enter <code>blog.yoursite.com</code>. You will be shown one CNAME record.</P>
        </Step>
        <Step title="Add the record where your DNS is managed">
          <P>
            That is usually your domain registrar or host, not WordPress itself. Certificates are issued automatically once the record is found, usually
            within a few minutes.
          </P>
        </Step>
        <Step title="Link to it">
          <P>Add a Blog item to your WordPress menu that points to the new address.</P>
        </Step>
      </Steps>
      <P>
        If you want the blog at <code>yoursite.com/blog</code> instead, your host or CDN has to forward that path to us. The Domains page shows the snippet
        for common setups. This needs the Growth plan or higher, and most managed WordPress hosts do not let you add a reverse proxy, so the subdomain is
        usually the simpler choice.
      </P>

      <H2 id="embed">Option 2: embed widget</H2>
      <P>
        Show your latest posts on any WordPress page. Each title links to the full post on your hosted blog. Create a key in Dashboard → your site →
        Integrations first.
      </P>
      <H3>With a Custom HTML block</H3>
      <Steps>
        <Step title="Add the block">
          <P>Edit the page, click the block inserter, and add a Custom HTML block where the list should go.</P>
        </Step>
        <Step title="Paste the snippet">
          <CodeBlock title="Custom HTML block" lang="html" code={EMBED} />
        </Step>
        <Step title="Update the page">
          <P>The editor preview may stay blank. Open the published page to see the list.</P>
        </Step>
      </Steps>
      <H3>With a shortcode</H3>
      <P>
        If you install the AutoBlog Sync plugin (option 3), it also adds a shortcode that outputs the same widget. You can use it in classic editor
        content, a Shortcode block, or a widget area, without importing anything.
      </P>
      <CodeBlock title="Shortcode" code={SHORTCODE} />
      <P>
        Attributes: <code>limit</code> (1 to 24, default 6), <code>layout</code> (<code>list</code> or <code>grid</code>, default list),{" "}
        <code>show</code> and <code>theme</code>, which work like the widget's <code>data-show</code> and <code>data-theme</code>. The shortcode uses the
        API key saved in the plugin settings. All widget options are on the <Link className={link} to="/docs/embed">embed widget page</Link>.
      </P>
      <Callout title="Some security plugins block outside scripts">
        <P>
          If the list does not appear, check whether a security or caching plugin sets a Content Security Policy. Allow <code>https://autoblog.app</code> in
          script-src and connect-src.
        </P>
      </Callout>

      <H2 id="plugin">Option 3: AutoBlog Sync plugin</H2>
      <P>
        The plugin copies your published posts into WordPress as regular posts, so they use your theme, show in your archives and feeds, and can be edited
        in wp-admin. Use this if your blog has to live inside WordPress.
      </P>
      <P>
        Requires WordPress 6.0 or later and PHP 7.4 or later. The source is in <code>integrations/wordpress/autoblog-sync/</code>.
      </P>

      <H3 id="install">Install</H3>
      <Steps>
        <Step title="Download the plugin">
          <P>
            Download <a className={link} href="/downloads/autoblog-sync.zip">autoblog-sync.zip</a>. Do not unzip it.
          </P>
        </Step>
        <Step title="Upload it">
          <P>In wp-admin, go to Plugins → Add New Plugin → Upload Plugin, choose the zip file, and click Install Now.</P>
        </Step>
        <Step title="Activate">
          <P>Click Activate. A new AutoBlog page appears under Settings.</P>
        </Step>
      </Steps>

      <H3 id="settings">Settings</H3>
      <P>Open Settings → AutoBlog and fill in:</P>
      <ParamTable
        rows={[
          { name: "API key", type: "ab_pk_...", required: true, description: "Created in Dashboard → your site → Integrations." },
          {
            name: "Import new posts as",
            type: "Draft | Published",
            description: "Draft lets you review each post in WordPress before it goes live. Published makes imported posts live straight away. Default Draft.",
          },
          { name: "Category", type: "category", description: "The WordPress category imported posts are filed under." },
          { name: "Author", type: "user", description: "The WordPress user shown as the author of imported posts." },
          { name: "Webhook signing secret", type: "whsec_...", description: "Used to check that webhook calls really come from AutoBlog. See below." },
          {
            name: "Canonical URL",
            type: "AutoBlog | WordPress",
            description: "Which copy search engines should treat as the original. Default AutoBlog. See duplicate content.",
          },
        ]}
      />
      <P>Save, then click Sync now to import existing posts. Posts are matched by their AutoBlog id, so running a sync twice does not create duplicates.</P>

      <H3 id="webhook">Instant updates with a webhook</H3>
      <P>Without a webhook, the plugin checks for new posts once an hour. With one, posts arrive within seconds of being published or updated.</P>
      <Steps>
        <Step title="Add the endpoint">
          <P>In Dashboard → your site → Integrations → Webhooks, add this URL, replacing the domain with yours:</P>
          <CodeBlock title="Webhook URL" code={WEBHOOK_URL} />
          <P>
            Select <code>post.published</code>, <code>post.updated</code> and <code>post.unpublished</code>.
          </P>
        </Step>
        <Step title="Copy the signing secret">
          <P>
            The secret starts with <code>whsec_</code> and is shown once. Paste it into the plugin's Webhook signing secret field and save. The plugin rejects any
            call whose signature does not match or is more than five minutes old.
          </P>
        </Step>
        <Step title="Send a test">
          <P>
            Publish or edit a post. The dashboard shows the last delivery status for the webhook; a 2xx means WordPress accepted it.
          </P>
        </Step>
      </Steps>
      <P>
        When a post is unpublished in AutoBlog, the plugin switches the WordPress copy back to draft. Details of the payload and signature are in the{" "}
        <Link className={link} to="/docs/webhooks">webhooks reference</Link>.
      </P>

      <H3 id="fallback-sync">Hourly fallback sync</H3>
      <P>
        The plugin also runs an hourly sync with WP-Cron, so posts still arrive if a webhook delivery fails or your site was down. WP-Cron only runs when
        someone visits your site. On a low-traffic site, or if <code>DISABLE_WP_CRON</code> is set, schedule <code>wp-cron.php</code> from your host's cron
        instead, or rely on the webhook.
      </P>

      <H3 id="edits">Editing imported posts</H3>
      <P>
        You can edit imported posts in WordPress, but if the post is later updated in AutoBlog, the next sync overwrites the title, content and excerpt.
        Your choice of status (draft or published) is kept. Make lasting changes in AutoBlog. To stop a post from syncing, move it to the trash in
        WordPress; the plugin skips trashed posts.
      </P>

      <H2 id="duplicate-content">Duplicate content</H2>
      <Callout tone="warning" title="Do not publish the same post in two places without a canonical">
        <P>
          If the plugin imports posts into WordPress and the same posts are also live on your hosted blog, search engines see two copies of each article.
          Pick one of these:
        </P>
        <List>
          <li>
            Keep only WordPress: import posts and do not connect a domain to the hosted blog, then set Canonical URL to WordPress in the plugin.
          </li>
          <li>
            Keep both: leave Canonical URL on AutoBlog (the default). Each WordPress copy then carries <code>rel=canonical</code> pointing to the post on
            your hosted blog, so that version is the one that ranks.
          </li>
        </List>
        <P>
          If you use an SEO plugin that sets its own canonical tag, check the page source after setup to make sure only one canonical tag is printed and
          that it points where you expect.
        </P>
      </Callout>

      <H2 id="troubleshooting">Troubleshooting</H2>
      <List>
        <li>
          <strong className="text-fg">Webhook deliveries fail with 401 or 403.</strong> The secret in the plugin is missing or does not match the one in the dashboard, or a
          security plugin or firewall is blocking requests to <code>/wp-json/</code>. Allow requests with the user agent <code>AutoBlog-Webhooks/1.0</code>.
        </li>
        <li>
          <strong className="text-fg">Webhook deliveries fail with 404.</strong> Pretty permalinks may be off. Go to Settings → Permalinks and save, or use{" "}
          <code>https://yoursite.com/?rest_route=/autoblog/v1/webhook</code>.
        </li>
        <li>
          <strong className="text-fg">Posts never arrive without the webhook.</strong> WP-Cron is not running. See{" "}
          <a className={link} href="#fallback-sync">hourly fallback sync</a>.
        </li>
        <li>
          <strong className="text-fg">Sync now says the key is invalid.</strong> The key was revoked or belongs to another site. Create a new one in
          Integrations.
        </li>
      </List>
    </>
  );
}
