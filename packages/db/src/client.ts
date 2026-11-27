import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
}

// Supabase connection. Use the TRANSACTION POOLER url (port 6543) for the app
// runtime on Vercel serverless; it doesn't support prepared statements, so
// `prepare: false` is required. Migrations use DIRECT_URL (see drizzle.config.ts).
const client = postgres(connectionString, { prepare: false });

export const db = drizzle(client, { schema, casing: "snake_case" });
export type DB = typeof db;
