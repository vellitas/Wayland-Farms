/**
 * Backfill variants.seed_count from the product's OWN text (name, then short description)
 * where an explicit "N seeds/ct/count/pcs" is stated. Never guesses a count. DRY-RUN
 * unless --commit.
 *   pnpm --filter @wayland/db exec tsx scripts/backfill-seed-counts.ts [--commit]
 */
import { writeFileSync } from "fs";
import { join } from "path";
import "../migrate/env";
import { db, sql } from "../src/index";
const COMMIT = process.argv.includes("--commit");

// A text yields a count only if it states exactly ONE plausible packet size (5..1000).
// Conflicting numbers (e.g. a packet "25 Seeds" plus a "produces 300 seeds" claim) -> skip,
// so we never publish a wrong customer-facing count.
function confidentCount(text: string | null | undefined): number | null {
  if (!text) return null;
  const t = text.replace(/(\d),(?=\d)/g, "$1"); // 1,000 -> 1000
  const nums = new Set<number>();
  for (const m of t.matchAll(/(\d{1,5})\s*seeds?\b/gi)) { const n = parseInt(m[1]!, 10); if (n >= 5 && n <= 1000) nums.add(n); }
  return nums.size === 1 ? [...nums][0]! : null;
}
function parseCount(name?: string | null, shortD?: string | null, desc?: string | null): { count: number; src: string } | null {
  const fromName = confidentCount(name); if (fromName != null) return { count: fromName, src: "name" };
  const fromShort = confidentCount(shortD); if (fromShort != null) return { count: fromShort, src: "short" };
  const fromDesc = confidentCount(desc); if (fromDesc != null) return { count: fromDesc, src: "desc" };
  return null;
}

async function main() {
  console.log(`=== backfill seed counts === ${COMMIT ? "COMMIT (live)" : "DRY-RUN"}\n`);
  const rows = (await db.execute(sql`
    select v.id, v.sku, p.name, p.short_description, p.description, p.kind
    from variants v join products p on p.id = v.product_id
    where v.seed_count is null and p.kind = 'seed'`)) as any[];

  const updates: { id: string; sku: string; count: number; src: string; name: string }[] = [];
  for (const r of rows) {
    const got = parseCount(r.name, r.short_description, r.description);
    if (got) updates.push({ id: r.id, sku: r.sku, count: got.count, src: got.src, name: r.name });
  }
  const bySrc = (s: string) => updates.filter((u) => u.src === s).length;
  console.log(`Seed variants missing a count: ${rows.length}`);
  console.log(`Backfillable with a confident single count: ${updates.length} (name ${bySrc("name")}, short ${bySrc("short")}, desc ${bySrc("desc")})`);
  console.log(`Still missing after this: ${rows.length - updates.length}\n`);
  const review = [["SKU", "Count", "Source", "Product"], ...updates.map((u) => [u.sku, String(u.count), u.src, u.name])];
  writeFileSync(join(process.env.HOME!, "Downloads/seed-count-backfill.csv"), review.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"));
  console.log("Review file -> ~/Downloads/seed-count-backfill.csv");
  console.log("Sample (first 14):");
  for (const u of updates.slice(0, 14)) console.log(`  ${String(u.count).padStart(4)} [${u.src}]  ${u.name.slice(0, 50)}`);

  if (COMMIT) {
    let n = 0;
    for (const u of updates) { await db.execute(sql`update variants set seed_count = ${u.count}, updated_at = now() where id = ${u.id}`); n++; }
    console.log(`\nCommitted ${n} seed counts.`);
  } else {
    console.log(`\nDry-run only. Review the CSV, then re-run with --commit to write.`);
  }
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
