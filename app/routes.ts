import { type RouteConfig, index, layout, prefix, route } from "@react-router/dev/routes";

// Fixed route map. Each file is owned by one agent (see AGENTS.md).
export default [
  // marketing-ui
  index("routes/home.tsx"),
  route("faq", "routes/faq.tsx"),
  route("terms", "routes/terms.tsx"),
  route("privacy", "routes/privacy.tsx"),
  route("showcase", "routes/showcase.tsx"),
  route("robots.txt", "routes/robots.ts"),
  route("sitemap.xml", "routes/sitemap.ts"),
  // docs (public)
  ...prefix("docs", [
    layout("routes/docs/layout.tsx", [
      index("routes/docs/index.tsx"),
      route("authentication", "routes/docs/authentication.tsx"),
      route("posts", "routes/docs/posts.tsx"),
      route("webhooks", "routes/docs/webhooks.tsx"),
      route("errors", "routes/docs/errors.tsx"),
      route("embed", "routes/docs/embed.tsx"),
      route("wordpress", "routes/docs/wordpress.tsx"),
      route("webflow", "routes/docs/webflow.tsx"),
      route("shopify", "routes/docs/shopify.tsx"),
      route("javascript", "routes/docs/javascript.tsx"),
    ]),
  ]),
  // auth-dashboard
  route("login", "routes/login.tsx"),
  route("signup", "routes/signup.tsx"),
  route("forgot-password", "routes/forgot-password.tsx"),
  route("reset-password", "routes/reset-password.tsx"),
  route("onboarding", "routes/onboarding.tsx"),
  route("invite/:token", "routes/invite.tsx"),
  ...prefix("dashboard", [
    layout("routes/dashboard/layout.tsx", [
      index("routes/dashboard/index.tsx"),
      route("sites/:siteId", "routes/dashboard/site.tsx"),
      route("sites/:siteId/posts/:postId", "routes/dashboard/post.tsx"),
      route("settings", "routes/dashboard/settings.tsx"),
      // domains
      route("sites/:siteId/domains", "routes/dashboard/domains.tsx"),
      // wave 2
      route("sites/:siteId/analytics", "routes/dashboard/analytics.tsx"),
      route("sites/:siteId/appearance", "routes/dashboard/appearance.tsx"),
      route("sites/:siteId/integrations", "routes/dashboard/integrations.tsx"),
      route("team", "routes/dashboard/team.tsx"),
      route("account", "routes/dashboard/account.tsx"),
    ]),
  ]),
  ...prefix("admin", [
    layout("routes/admin/layout.tsx", [
      index("routes/admin/index.tsx"),
      route("orgs/:orgId", "routes/admin/org.tsx"),
    ]),
  ]),
] satisfies RouteConfig;
