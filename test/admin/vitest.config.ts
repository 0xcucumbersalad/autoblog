import { defineConfig } from "vitest/config";

// Pure-function tests for the admin panel helpers (no Workers runtime needed).
// Run: npx vitest run --config test/admin/vitest.config.ts
export default defineConfig({
  test: {
    root: new URL("../..", import.meta.url).pathname,
    include: ["test/admin/**/*.test.ts"],
    environment: "node",
  },
});
