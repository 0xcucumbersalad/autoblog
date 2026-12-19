import { reactRouter } from "@react-router/dev/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    tailwindcss(),
    reactRouter(),
  ],
  // Let the Worker answer CORS preflights (public Content API) instead of Vite's dev middleware.
  server: { cors: false },
  resolve: {
    tsconfigPaths: true,
  },
});
