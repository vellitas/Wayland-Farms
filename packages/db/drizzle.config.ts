import { defineConfig } from "drizzle-kit";
import { config } from "dotenv";
import { join } from "node:path";

// drizzle-kit runs with cwd = packages/db; repo root .env is two levels up.
config({ path: join(process.cwd(), "..", "..", ".env") });

export default defineConfig({
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    // Migrations run over the DIRECT connection (port 5432), not the pooler.
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL!,
  },
  casing: "snake_case",
  verbose: true,
  strict: true,
});
