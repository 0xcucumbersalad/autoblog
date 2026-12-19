import { defineConfig } from "vitest/config";

// Pure-function tests for API keys + webhooks validation (server/integrations/validate.ts).
// Run: npx vitest run --config test/integrations/vitest.config.ts
export default defineConfig({
  test: {
    root: new URL("../..", import.meta.url).pathname,
    include: ["test/integrations/**/*.test.ts"],
    environment: "node",
  },
});
