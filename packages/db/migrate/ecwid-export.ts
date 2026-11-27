/**
 * Snapshot the entire Ecwid store to raw JSON on disk.
 *
 *   pnpm ecwid:export
 *
 * Writes to data/ecwid-export/<timestamp>/*.json (gitignored — may contain PII).
 * Run this BEFORE cancelling the Ecwid plan. It is read-only and safe to re-run.
 */
import { exportDir } from "./env"; // must be first — loads .env
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { EcwidClient } from "./ecwid-client";

async function main() {
  const client = new EcwidClient();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = join(exportDir, stamp);
  await mkdir(dir, { recursive: true });

  const save = async (name: string, data: unknown) => {
    await writeFile(join(dir, `${name}.json`), JSON.stringify(data, null, 2));
    const n = Array.isArray(data) ? data.length : 1;
    console.log(`  ✓ ${name}.json (${n} record${n === 1 ? "" : "s"})`);
  };

  console.log(`Exporting Ecwid store → ${dir}\n`);

  // Each resource is independent: a missing API scope (e.g. read_customers)
  // shouldn't abort the whole snapshot.
  const tasks: Array<[string, () => Promise<unknown>]> = [
    ["products", () => client.paginate("products")],
    ["categories", () => client.paginate("categories")],
    ["orders", () => client.paginate("orders")],
    ["customers", () => client.paginate("customers")],
    ["coupons", () => client.paginate("discount_coupons")],
    ["profile", () => client.profile()],
  ];

  const failed: string[] = [];
  for (const [name, fetchFn] of tasks) {
    console.log(`${name}…`);
    try {
      await save(name, await fetchFn());
    } catch (e) {
      failed.push(name);
      console.warn(`  ✗ skipped ${name}: ${(e as Error).message.slice(0, 120)}`);
    }
  }

  console.log(`\nDone. Snapshot at ${dir}`);
  if (failed.length) {
    console.log(`Incomplete: ${failed.join(", ")} (check the Ecwid token's API scopes).`);
  }
  console.log("Next: run `pnpm ecwid:import` to load it into your database.");
}

main().catch((e) => {
  console.error("\nExport failed:", e.message);
  process.exit(1);
});
