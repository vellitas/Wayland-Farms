import "../migrate/env";
import { db, schema, sql, eq } from "../src/index";

/**
 * Backfill display_number (WF-YYMMDD-NN) for existing orders, numbered by their
 * order date in US Eastern time, in creation order within each day.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/backfill-order-numbers.ts
 */

function stamp(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "2-digit", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}${get("month")}${get("day")}`;
}

async function main() {
  const rows = (await db.execute(sql`select id, created_at from orders order by created_at asc, order_number asc`)) as unknown as { id: string; created_at: string }[];
  const perDay = new Map<string, number>();
  let n = 0;
  for (const r of rows) {
    const s = stamp(new Date(r.created_at));
    const seq = (perDay.get(s) ?? 0) + 1;
    perDay.set(s, seq);
    const display = `WF-${s}-${String(seq).padStart(2, "0")}`;
    await db.update(schema.orders).set({ displayNumber: display }).where(eq(schema.orders.id, r.id));
    n++;
  }
  console.log(`Backfilled display_number on ${n} orders across ${perDay.size} days.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
