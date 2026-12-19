# AutoBlog — working agreement

A site owner pastes a URL, we scan the site, plan blog topics, write posts with an LLM, and publish them on a schedule to `blog.theirsite.com` (CNAME, Cloudflare for SaaS) or `theirsite.com/blog` (customer proxy). One Cloudflare Worker: React Router v8 (SSR UI) + Hono (`/api/*`) + customer blog renderer (by Host) + hourly cron + Workflows.

## Setup
```
nvm use            # Node 24.19 (.nvmrc). C3/wrangler need >= 22.19
npm install
cp .dev.vars.example .dev.vars
npm run db:generate && npm run db:migrate:local
npm run dev
```

## Stack facts
- Env in server code: handlers receive `env`; in React Router loaders/actions use `import { env } from "cloudflare:workers"`.
- DB: Drizzle on D1. `server/db/schema.ts` (app tables, shared contract) + `server/db/auth-schema.ts` (Better Auth). Migrations: `drizzle-kit generate` -> `drizzle/`, applied with `wrangler d1 migrations apply auto-blog --local`.
- LLM: AI SDK v7 (`ai`). Default: platform model `@ai-sdk/deepseek` with `env.PLATFORM_MODEL` (`deepseek-flash`) and the `DEEPSEEK_API_KEY` secret. A workspace can connect its own OpenAI-compatible endpoint via `@ai-sdk/openai-compatible` (row in `llm_configs`, key encrypted).
- Limits: `shared/plans.ts` (self-hosted edition: one plan, no limits, no billing). Analysis shape: `shared/analysis.ts`.
- Bindings (wrangler.jsonc): DB, CACHE (KV), BROWSER, POST_WORKFLOW, ANALYZE_LIMITER; cron `0 * * * *`. Run `npx wrangler types` after editing wrangler.jsonc.

## Rules
- Tenant isolation: org id comes from the session (`c.get("orgId")`), never from the request body or URL. Always check a site/post belongs to that org.
- Every outbound fetch to a user-supplied URL (crawler, customer LLM base URL) goes through `server/security/ssrf.ts`.
- LLM output -> markdown -> sanitized HTML (`server/markdown.ts`). Never render raw model HTML.
- Customer-facing UI copy never names vendors (no DeepSeek, Cloudflare, AI SDK, OpenAI). Say "AI", "our infrastructure", "OpenAI-compatible API" (allowed on the BYOK settings form, FAQ and Terms, since it is a technical requirement).
- No monospace fonts in UI. Fonts: Big Shoulders Display (display), Instrument Sans (body).
- Verify with `npx tsc -b` and `npm test` before opening a pull request.
