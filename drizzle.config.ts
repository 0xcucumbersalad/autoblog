import { defineConfig } from "drizzle-kit";

// Generate SQL only; apply with `wrangler d1 migrations apply auto-blog --local|--remote`.
export default defineConfig({
  dialect: "sqlite",
  schema: "./server/db/schema.ts",
  out: "./drizzle",
});
