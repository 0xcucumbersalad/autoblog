// Owner: billing-domains agent. Reverse-proxy snippets for the yoursite.com/blog setup.

export interface ProxySnippet {
  id: "cloudflare" | "vercel" | "netlify" | "nginx";
  label: string;
  filename: string;
  code: string;
}

export function blogOrigin(siteSlug: string, env: Pick<Env, "BLOG_ROOT_DOMAIN">): string {
  return `${siteSlug}.${env.BLOG_ROOT_DOMAIN}`;
}

/** All point at https://<slug>.<BLOG_ROOT_DOMAIN>/blog/. */
export function proxySnippets(siteSlug: string, env: Pick<Env, "BLOG_ROOT_DOMAIN">, customerHost = "yoursite.com"): ProxySnippet[] {
  const h = blogOrigin(siteSlug, env);
  return [
    {
      id: "cloudflare",
      label: "Cloudflare Worker",
      filename: "worker.js",
      code: `// Worker route: ${customerHost}/blog*\nexport default {\n  fetch(req) {\n    const url = new URL(req.url);\n    url.hostname = "${h}";\n    return fetch(new Request(url, req));\n  },\n};`,
    },
    {
      id: "vercel",
      label: "Vercel",
      filename: "vercel.json",
      code: `{\n  "rewrites": [\n    { "source": "/blog", "destination": "https://${h}/blog/" },\n    { "source": "/blog/:path*", "destination": "https://${h}/blog/:path*" }\n  ]\n}`,
    },
    {
      id: "netlify",
      label: "Netlify",
      filename: "_redirects",
      code: `/blog    https://${h}/blog/         200!\n/blog/*  https://${h}/blog/:splat  200!`,
    },
    {
      id: "nginx",
      label: "Nginx",
      filename: "nginx.conf",
      code: `location /blog/ {\n  proxy_pass https://${h}/blog/;\n  proxy_set_header Host ${h};\n  proxy_ssl_server_name on;\n}`,
    },
  ];
}
