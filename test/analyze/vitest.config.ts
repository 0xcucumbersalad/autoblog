import { defineConfig } from "vitest/config";

// Pure-function tests for the analyze/crawl/ai modules (plain node env).
// Run: npx vitest run --config test/analyze/vitest.config.ts
export default defineConfig({
  test: {
    root: new URL("../..", import.meta.url).pathname,
    include: ["test/analyze/**/*.test.ts"],
    environment: "node",
  },
});
