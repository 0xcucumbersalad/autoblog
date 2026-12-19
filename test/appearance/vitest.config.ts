import { defineConfig } from "vitest/config";

// Blog appearance: server/site-theme service (with fake D1/KV) + pure form helpers.
// Run: npx vitest run --config test/appearance/vitest.config.ts
export default defineConfig({
  resolve: { alias: { "~": new URL("../../app", import.meta.url).pathname } },
  test: {
    root: new URL("../..", import.meta.url).pathname,
    include: ["test/appearance/**/*.test.ts"],
    environment: "node",
  },
});
