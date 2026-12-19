import { defineConfig } from "vitest/config";

// Pure-function tests for team + account helpers (server/team, server/account/deletion).
// Run: npx vitest run --config test/team/vitest.config.ts
export default defineConfig({
  test: {
    root: new URL("../..", import.meta.url).pathname,
    include: ["test/team/**/*.test.ts"],
    environment: "node",
  },
});
