=== AutoBlog Sync ===
Contributors: autoblog
Tags: blog, content, import, seo, webhook
Requires at least: 6.0
Tested up to: 6.9
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Import the posts AutoBlog writes for your site into WordPress and keep them up to date.

== Description ==

AutoBlog plans and writes blog posts for your site. This plugin copies those posts into WordPress:

* Hourly automatic sync, plus a "Sync now" button.
* Instant updates through signed webhooks (optional).
* New or changed posts only: each post is matched by its AutoBlog id, and only fetched again when it changed.
* Choose whether new posts arrive as drafts or published, and set their category and author.
* Canonical URL: point search engines to the AutoBlog copy (default) or keep the WordPress URL. Works with Yoast SEO and Rank Math.
* FAQ sections are added at the end of each post as a heading and a definition list.
* `[autoblog_posts]` shortcode for a latest-posts widget.

No block editor dependencies, no external libraries.

= Shortcode =

`[autoblog_posts limit="6" layout="list"]`

* `limit`: 1 to 24 (default 6)
* `layout`: `list` or `grid`
* `show`: comma list of `date,description,readingTime` (default: all)
* `theme`: `inherit`, `light` or `dark`

The widget loads a small script from AutoBlog and shows your latest posts with links to your AutoBlog blog.

= External service =

This plugin connects to the AutoBlog Content API (https://autoblog.app/api/v1 by default) with your API key to read your published posts, and the shortcode loads https://autoblog.app/embed.js in visitors' browsers. No data from your WordPress site is sent to AutoBlog. See the AutoBlog Terms (https://autoblog.app/terms) and Privacy Policy (https://autoblog.app/privacy).

== Installation ==

1. Upload the `autoblog-sync` folder to `/wp-content/plugins/`, or install the zip from Plugins → Add New → Upload Plugin.
2. Activate the plugin.
3. In your AutoBlog dashboard open your site → Integrations and create an API key.
4. In WordPress go to Settings → AutoBlog, paste the key and save. Click "Sync now".
5. Optional, for instant updates: in AutoBlog → Integrations add a webhook pointing to the URL shown on the settings page (`https://your-site.com/wp-json/autoblog/v1/webhook`) and paste the signing secret (`whsec_…`) into the plugin settings.

== Frequently Asked Questions ==

= Will editing an imported post in WordPress be overwritten? =

Yes, when the post changes in AutoBlog the WordPress copy is updated with the new version. Edit posts in AutoBlog, or use the `autoblog_sync_post_data` filter to keep fields you change locally.

= What happens when I unpublish a post in AutoBlog? =

With webhooks enabled, the WordPress copy is moved back to draft right away. If you delete an imported post in WordPress, it is not imported again.

= Which canonical setting should I use? =

If your AutoBlog blog is also public, leave "Point to the AutoBlog post" so search engines treat the AutoBlog copy as the original. If WordPress is the only place readers see the posts, choose "Keep the WordPress URL".

= The sync says 401 or 429 =

401 means the API key is wrong or was revoked: create a new one in AutoBlog. 429 means too many requests: the next hourly sync will continue where it left off.

== Changelog ==

= 1.0.0 =
* First release.

== Upgrade Notice ==

= 1.0.0 =
First release.
