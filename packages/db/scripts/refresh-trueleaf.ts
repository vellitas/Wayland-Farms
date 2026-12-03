import "../migrate/env";
import { db, sql } from "../src/index";

/**
 * Reconcile our True Leaf offerings against the vendor's authoritative JSON-LD
 * (price + availability per variant), which is reliable and clean, unlike the AI
 * read of the headless page that occasionally hallucinated a size (e.g. a phantom
 * 5 lb Chiltepin pulled from a neighboring product). For each True Leaf product we
 * match each stored offering to its nearest live price and: correct the price and
 * stock when it is within tolerance, or REMOVE it as a phantom when it matches no
 * live variant. We do not add missing sizes (that needs labels), only clean.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/refresh-trueleaf.ts [--apply] [delayMs]
 */

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const TOL = 0.2; // a stored price within 20% of a live price is the same variant (drift); beyond that, phantom
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function liveOffers(url: string): Promise<{ priceCents: number; oos: boolean }[] | null> {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) return null;
    const html = await r.text();
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    for (const t of blocks) {
      try {
        const j = JSON.parse(t) as { "@type"?: string; "@graph"?: unknown[]; offers?: unknown };
        const prod = j["@type"] === "Product" ? j : (j["@graph"] as { "@type"?: string; offers?: unknown }[] | undefined)?.find((n) => n["@type"] === "Product");
        const offers = (prod as { offers?: unknown } | undefined)?.offers;
        if (offers) {
          const arr = (Array.isArray(offers) ? offers : [offers]) as { price?: string | number; availability?: string }[];
          const out = arr.map((o) => ({ priceCents: Math.round(parseFloat(String(o.price)) * 100), oos: /OutOfStock/i.test(o.availability ?? "") })).filter((o) => o.priceCents > 0);
          if (out.length) return out;
        }
      } catch { /* skip bad block */ }
    }
    return null;
  } catch { return null; }
}

async function main() {
  const apply = process.argv.includes("--apply");
  const delayMs = Number(process.argv.find((a) => /^\d+$/.test(a))) || 1500;
  const rows = (await db.execute(sql`
    select distinct o.url u from vendor_offerings o join vendors v on v.id = o.vendor_id
    where v.name = 'True Leaf Market' and o.url like '%/products/%'`)) as unknown as { u: string }[];
  console.log(`${apply ? "APPLY" : "DRY RUN"}: reconciling ${rows.length} True Leaf products against JSON-LD (${delayMs}ms)...`);

  let priced = 0, stocked = 0, removed = 0, unreadable = 0, perfect = 0;
  for (const { u } of rows) {
    const live = await liveOffers(u);
    await sleep(delayMs);
    if (!live) { unreadable++; continue; }
    const stored = (await db.execute(sql`select id, price_cents, in_stock from vendor_offerings where url = ${u}`)) as unknown as { id: string; price_cents: number; in_stock: boolean }[];
    let changed = false;
    for (const s of stored) {
      let best: { priceCents: number; oos: boolean } | null = null, bestDiff = Infinity;
      for (const l of live) { const d = Math.abs(l.priceCents - s.price_cents) / l.priceCents; if (d < bestDiff) { bestDiff = d; best = l; } }
      if (!best || bestDiff > TOL) {
        // matches no live variant -> phantom
        removed++; changed = true;
        if (apply) await db.execute(sql`delete from vendor_offerings where id = ${s.id}`);
        continue;
      }
      const newPrice = best.priceCents, newStock = !best.oos;
      if (newPrice !== s.price_cents) { priced++; changed = true; if (apply) await db.execute(sql`update vendor_offerings set price_cents = ${newPrice}, updated_at = now() where id = ${s.id}`); }
      if (newStock !== s.in_stock) { stocked++; changed = true; if (apply) await db.execute(sql`update vendor_offerings set in_stock = ${newStock}, last_checked_at = now(), updated_at = now() where id = ${s.id}`); }
    }
    if (!changed) perfect++;
  }
  console.log(`Done. ${perfect} already correct, ${priced} prices corrected, ${stocked} stock corrected, ${removed} phantoms removed, ${unreadable} unreadable.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
