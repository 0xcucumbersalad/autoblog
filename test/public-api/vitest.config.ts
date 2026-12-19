import { defineConfig } from "vitest/config";

// Public Content API + webhooks, run in node over the node:sqlite D1 shim (test/analytics/d1-shim.ts).
export default defineConfig({
  test: {
    include: ["test/public-api/**/*.test.ts"],
    environment: "node",
  },
});
