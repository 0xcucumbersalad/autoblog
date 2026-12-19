import { defineConfig } from "vitest/config";

// Pure-function tests for brand detection (server/crawl/brand), plain node env.
// Run: npx vitest run --config test/brand/vitest.config.ts
export default defineConfig({
  test: {
    root: new URL("../..", import.meta.url).pathname,
    include: ["test/brand/**/*.test.ts"],
    environment: "node",
  },
});
