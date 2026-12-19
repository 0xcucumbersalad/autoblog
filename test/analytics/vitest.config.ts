import { defineConfig } from "vitest/config";

// Pure-function tests for analytics (no Workers runtime needed).
export default defineConfig({
  test: {
    include: ["test/analytics/**/*.test.ts"],
    environment: "node",
  },
});
