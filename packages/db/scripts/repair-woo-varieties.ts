import "../migrate/env";
import { db, sql } from "../src/index";

/**
 * Repair variety names corrupted by the old WooCommerce title regex, which split
 * on a bare hyphen and so truncated names like "Chinese Five-Color" to "Chinese
 * Five". Re-fetch each product title (deduped by URL) and re-derive the variety
 * with the fixed rule (split only on a pipe or a space-surrounded dash). Only the
 * three WooCommerce vendors were affected.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/repair-woo-varieties.ts [--apply] [delayMs]
 */

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const VENDORS = ["A.W. Whaley", "Adaptive Seeds", "Commonwealth Seeds"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;|&#x27;/gi, "'").replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));

const deriveVariety = (title: string) => title.replace(/\s*\|\s*[^|]*$/, "").trim() || title.trim();

async function titleOf(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const html = await r.text();
    const raw = (html.match(/<h1[^>]*product_title[^>]*>([^<]+)<\/h1>/i) || html.match(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i) || [])[1];
    return raw ? decode(raw) : null;
  } catch { return null; }
}

async function main() {
  const apply = process.argv.includes("--apply");
  const delayMs = Number(process.argv.find((a) => /^\d+$/.test(a))) || 600;
  const rows = (await db.execute(sql`
    select o.url, min(o.variety) variety
    from vendor_offerings o join vendors ven on ven.id = o.vendor_id
    where ven.name in (${sql.join(VENDORS.map((v) => sql`${v}`), sql`, `)}) and o.url like 'http%'
    group by o.url`)) as unknown as { url: string; variety: string }[];
  console.log(`${apply ? "APPLY" : "DRY RUN"}: checking ${rows.length} product URLs across ${VENDORS.length} Woo vendors (${delayMs}ms)...`);

  let changed = 0, same = 0, unreadable = 0, shown = 0;
  for (const { url, variety } of rows) {
    const title = await titleOf(url);
    await sleep(delayMs);
    if (!title) { unreadable++; continue; }
    const next = deriveVariety(title);
    if (!next || next === variety) { same++; continue; }
    changed++;
    if (shown < 30) { console.log(`  "${variety}"  ->  "${next}"`); shown++; }
    if (apply) await db.execute(sql`update vendor_offerings set variety = ${next}, updated_at = now() where url = ${url}`);
  }
  console.log(`Done. ${changed} varieties ${apply ? "repaired" : "would change"}, ${same} already correct, ${unreadable} unreadable.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
