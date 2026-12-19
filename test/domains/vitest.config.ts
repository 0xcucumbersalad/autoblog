import { defineConfig } from "vitest/config";

// Pure-function tests for custom domains: hostname validation, proxy snippets, custom hostname status.
export default defineConfig({
  test: {
    include: ["test/domains/**/*.test.ts"],
    environment: "node",
  },
});
