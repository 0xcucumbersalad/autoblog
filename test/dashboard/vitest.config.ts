import { defineConfig } from "vitest/config";

// Pure-function tests for dashboard helpers (server/sites.ts, server/auth.ts, AuthForm).
// Run: npx vitest run --config test/dashboard/vitest.config.ts
export default defineConfig({
  test: {
    root: new URL("../..", import.meta.url).pathname,
    include: ["test/dashboard/**/*.test.ts"],
    environment: "node",
  },
});
