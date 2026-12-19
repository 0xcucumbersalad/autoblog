import { defineConfig } from "vitest/config";

// Embed widget + handler tests. The widget runs against a tiny hand-written DOM mock.
export default defineConfig({
  test: {
    include: ["test/embed/**/*.test.ts"],
    environment: "node",
  },
});
