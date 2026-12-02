import "../migrate/env";
import { db, schema, eq, sql } from "../src/index";

/**
 * Lightweight stock refresh. Re-reads each vendor product page's STRUCTURED data
 * (Shopify JSON-LD offers: price + availability) and updates in_stock on our
 * offerings by matching price. No AI, so it is cheap and fast enough to run
 * several times a week, which matters in restock season when items come back in
 * stock without notice. Prices and new sizes are handled by the monthly
 * AI refresh; this one only tracks availability.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/refresh-stock.ts [delayMs]
 * Requires DATABASE_URL.
 */

const UA = "Mozilla/5.0 (compatible; WaylandFarmsSourcing/1.0; +https://waylandfarms.com)";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function proxied(url: string): string {
  const tpl = process.env.SCRAPER_PROXY_TEMPLATE;
  return tpl ? tpl.replace("{url}", encodeURIComponent(url)) : url;
}
/**
 * Fetch a page; on a block, retry via the scraping proxy ONLY when allowed.
 * We allow the (credit-costing) proxy just for products linked to our catalog,
 * so a blocked vendor's whole browse-database doesn't burn proxy credits daily.
 */
async function fetchHtml(url: string, allowProxy: boolean): Promise<string> {
  const once = async (u: string) => {
    try { const r = await fetch(u, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow" }); return { ok: r.ok, body: r.ok ? await r.text() : "" }; }
    catch { return { ok: false, body: "" }; }
  };
  let res = await once(url);
  if ((!res.ok || res.body.length < 500) && allowProxy && process.env.SCRAPER_PROXY_TEMPLATE) res = await once(proxied(url));
  return res.body;
}

/** price(cents) -> inStock, parsed from a product page's JSON-LD offers. */
async function availabilityByPrice(url: string, allowProxy: boolean): Promise<Map<number, boolean> | null> {
  try {
    const html = await fetchHtml(url, allowProxy);
    if (!html) return null;
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    let product: { offers?: unknown } | null = null;
    for (const t of blocks) {
      try {
        const j = JSON.parse(t as string) as { "@graph"?: unknown[]; "@type"?: string };
        const arr = (j["@graph"] as { "@type"?: string }[] | undefined) ?? [j];
        for (const n of arr) if ((n as { "@type"?: string })["@type"] === "Product") product = n as { offers?: unknown };
      } catch { /* skip bad block */ }
    }
    if (!product?.offers) return null;
    const offers = (Array.isArray(product.offers) ? product.offers : [product.offers]) as { price?: string | number; availability?: string }[];
    const map = new Map<number, boolean>();
    for (const o of offers) {
      const cents = Math.round((parseFloat(String(o.price)) || 0) * 100);
      if (cents <= 0) continue;
      map.set(cents, /InStock/i.test(o.availability ?? ""));
    }
    return map.size ? map : null;
  } catch {
    return null;
  }
}

async function main() {
  const delayMs = Number(process.argv[2]) || 1500;
  // Proxy credits are only spent on products linked to our catalog (bool_or linked).
  const urls = (await db.execute(sql`
    select url, bool_or(product_id is not null) as linked
    from vendor_offerings where url is not null and url <> '' group by url`)) as unknown as { url: string; linked: boolean }[];
  console.log(`Checking stock across ${urls.length} vendor product pages (rate-limited ${delayMs}ms)...`);

  let checked = 0, toIn = 0, toOut = 0, failed = 0;
  for (const { url, linked } of urls) {
    const map = await availabilityByPrice(url, Boolean(linked));
    if (!map) { failed++; await sleep(delayMs); continue; }
    const offs = await db.query.vendorOfferings.findMany({ where: eq(schema.vendorOfferings.url, url), columns: { id: true, priceCents: true, inStock: true } });
    for (const o of offs) {
      const avail = map.get(o.priceCents);
      if (avail === undefined || avail === o.inStock) continue;
      await db.update(schema.vendorOfferings).set({ inStock: avail, lastCheckedAt: new Date(), updatedAt: new Date() }).where(eq(schema.vendorOfferings.id, o.id));
      if (avail) toIn++; else toOut++;
    }
    checked++;
    await sleep(delayMs);
  }
  console.log(`Done. ${checked} pages checked; ${toIn} sizes back in stock, ${toOut} now out of stock; ${failed} pages unreadable.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
