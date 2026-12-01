import "../migrate/env";
import { db, sql } from "../src/index";

/**
 * Enable Row-Level Security on every table in the public schema. Supabase exposes
 * a REST API over public tables using the anon key; with RLS off, that key can
 * read/write them. This app never uses that API, it talks to Postgres through
 * Drizzle over the connection string (the postgres role, which bypasses RLS), so
 * enabling RLS with no policies closes the public API without affecting the app.
 *
 * Run after any migration that adds tables:
 *   pnpm --filter @wayland/db exec tsx scripts/enable-rls.ts
 */

async function main() {
  const tables = (await db.execute(sql`
    select tablename from pg_tables
    where schemaname = 'public' and tablename not like '\\_\\_%'
    order by tablename`)) as unknown as { tablename: string }[];

  let enabled = 0;
  for (const t of tables as unknown as { tablename: string }[]) {
    await db.execute(sql.raw(`alter table public.${JSON.stringify(t.tablename)} enable row level security`));
    enabled++;
    console.log("  RLS enabled:", t.tablename);
  }
  console.log(`\nRow-Level Security enabled on ${enabled} public tables.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
