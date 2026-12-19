<div align="center">

# AutoBlog

**Your site's blog, written from your own pages.**

AutoBlog reads a website, plans the topics its customers search for, writes SEO posts with AI, and publishes them on a schedule to a blog that matches the site's own design. Runs entirely on Cloudflare Workers.

[Live demo](https://autoblog-demo.edgie.workers.dev) · [Showcase](https://autoblog-demo.edgie.workers.dev/showcase) · [Docs](https://autoblog-demo.edgie.workers.dev/docs) · [Self-host](#self-host-in-5-minutes)

![AutoBlog homepage](docs/images/home.png)

</div>

## What it does

1. **Scan.** Paste a URL. AutoBlog crawls the homepage and key pages (rendering JavaScript sites in a headless browser when needed) and works out the business, audience, tone and keywords.
2. **Plan.** It proposes blog formats that fit the business (how-to guides, comparisons, buyer's guides, local guides…) with concrete titles.
3. **Write.** Each post is outlined, then written in the brand's voice: 1,000–1,600 words, real internal links to the site's own pages, SEO title and description, FAQ with structured data.
4. **Publish.** Posts go out on the days and time you pick, in your timezone. Review each draft, or switch on autopilot.
5. **Match the design.** The blog copies the site's logo, colours, fonts, header style, buttons, heading style, page width and spacing, and picks a layout that fits the kind of site.

## One renderer, four layouts, every brand

AutoBlog detects the site type and picks a layout automatically. Owners can change anything on the Appearance page, with a live preview.

| Online store → **Cards** | Local business → **Sidebar** |
|---|---|
| ![Cards layout](docs/images/showcase-cards.png) | ![Sidebar layout](docs/images/showcase-sidebar.png) |
| **Software → Minimal** | **Publication → Magazine** |
| ![Minimal layout](docs/images/showcase-minimal.png) | ![Magazine layout](docs/images/showcase-magazine.png) |

The brands above are made up. Try them in the [showcase](https://autoblog-demo.edgie.workers.dev/showcase).

## Features

- **Site scan and topic plan** with any OpenAI-compatible model (DeepSeek, OpenAI, OpenRouter, Groq, Together, Mistral, Fireworks, or your own endpoint)
- **Brand matching** without AI: logo or text wordmark, colours (including modern CSS colour syntax and CSS variables), fonts, nav and footer links, header tone and logo position, button style, heading weight/case/tracking, page width, density, image style
- **Contrast guarantees**: every theme is checked so body text, links, buttons and headers stay readable
- **Four blog layouts** (minimal, magazine, cards, sidebar) with RSS, sitemap, canonical URLs, Open Graph and JSON-LD (Article, FAQ)
- **Scheduling** that's exact to the minute and DST-safe, with an approval step or autopilot
- **Your domain**: `blog.yoursite.com` via Cloudflare for SaaS, or `yoursite.com/blog` behind your own proxy (snippets for Cloudflare, Vercel, Netlify, Nginx)
- **Cookieless analytics**: views, daily visitors, top posts, sources (search, AI assistants, social) and countries
- **Content API, webhooks and embed widget** to put posts on any site, plus a WordPress plugin and Shopify/Webflow sync handlers
- **Teams**: workspaces, invites, roles; account export and deletion
- **Admin panel** with audit log
- **Security**: SSRF-guarded crawler and webhooks, sanitized HTML, strict blog CSP, encrypted API keys, rate limits, Turnstile on public scans

![Docs](docs/images/docs.png)

## How it works

```mermaid
flowchart LR
  U[Site owner] -->|pastes URL| W[Cloudflare Worker<br/>React Router + Hono]
  W -->|fetch + HTMLRewriter| S[Customer site]
  W -->|SPA fallback| BR[Browser Rendering]
  W -->|scan + write| AI[(OpenAI-compatible model)]
  W <--> D1[(D1)]
  W <--> KV[(KV cache)]
  C[Hourly cron] --> WF[Workflows:<br/>draft → approve → sleepUntil → publish]
  WF --> D1
  V[Blog visitor] -->|blog.site.com| W
  W -->|webhooks| CMS[WordPress / Shopify / Webflow]
```

Everything is one Worker: the marketing site, dashboard and admin (React Router v8 + shadcn/ui), the API (Hono), the customer blogs (server-rendered HTML, no JavaScript), the hourly scheduler and the post-writing Workflow. Data lives in D1, caches in KV.

## Self-host in 5 minutes

You need Node 22.19+ (24 recommended) and a Cloudflare account. The $5/month Workers Paid plan covers everything AutoBlog uses (D1, KV, Workflows, cron, Browser Rendering); the free plan is fine for trying it out, with lower limits.

```sh
git clone https://github.com/0xcucumbersalad/autoblog
cd autoblog
npm install
cp .dev.vars.example .dev.vars    # fill in the values below
npm run db:migrate:local
npm run dev                        # http://localhost:5173
```

Minimum `.dev.vars`:

| Variable | What it's for |
|---|---|
| `DEEPSEEK_API_KEY` | Default AI for scans and posts (or leave empty and connect any OpenAI-compatible key per workspace in Settings) |
| `BETTER_AUTH_SECRET` | Session signing: `openssl rand -hex 32` |
| `ENCRYPTION_KEY` | Encrypts stored API keys: `openssl rand -base64 32` |
| `TURNSTILE_SECRET_KEY` | Bot check on the public scan (the default test key always passes locally) |
| `CF_API_TOKEN`, `CF_ZONE_ID` | Optional: custom blog domains via Cloudflare for SaaS |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional: Google sign-in |

### Deploy to Cloudflare

```sh
npx wrangler login
# set APP_URL, BLOG_ROOT_DOMAIN, CNAME_TARGET and ADMIN_EMAILS in wrangler.jsonc
npx wrangler secret put DEEPSEEK_API_KEY      # and the other secrets above
npm run deploy                                  # provisions D1 + KV on first deploy
npm run db:migrate:remote
```

Then point `*.yourdomain` at the Worker for hosted blogs, and (optionally) enable Cloudflare for SaaS custom hostnames with `CNAME_TARGET` as the fallback origin. Transactional email uses the Workers `send_email` binding: run `npx wrangler email sending enable yourdomain.com`.

## Put posts on any site

```html
<div data-autoblog data-key="ab_pk_..." data-limit="6" data-layout="grid"></div>
<script src="https://your-autoblog.example/embed.js" async></script>
```

- **Content API**: `GET /api/v1/posts`, `GET /api/v1/posts/:slug`, `GET /api/v1/site` with a publishable key ([docs](https://autoblog-demo.edgie.workers.dev/docs/posts))
- **Webhooks**: `post.published`, `post.updated`, `post.unpublished`, HMAC-signed ([docs](https://autoblog-demo.edgie.workers.dev/docs/webhooks))
- **WordPress**: the AutoBlog Sync plugin in [`integrations/wordpress`](integrations/wordpress) imports posts and keeps them in sync
- **Shopify and Webflow**: a theme section, an embed snippet and webhook handlers that sync posts into the native blog or CMS ([`integrations/`](integrations))

## Development

```sh
npm test              # all unit suites (vitest)
npx tsc -b            # typecheck
npm run build         # production build
```

Project layout:

```
app/                 React Router routes and components (marketing, dashboard, admin, docs)
server/api/          Hono API routes
server/crawl/        crawler, SSRF guard use, brand and style detection
server/ai/           prompts, scan and post writing (AI SDK)
server/theme/        theme engine: brand + overrides → contrast-safe blog theme
server/blog/         customer blog renderer, layouts, cache
server/scheduling/   schedule → slots, hourly dispatcher
server/workflows/    post-writing Workflow
server/public-api/   Content API and webhooks
integrations/        WordPress plugin, Shopify and Webflow packages
```

See [AGENTS.md](AGENTS.md) for architecture notes and coding rules.

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md), and report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[AGPL-3.0](LICENSE). You can use, modify and self-host AutoBlog freely. If you run a modified version as a network service, you must make your changes available under the same license.
