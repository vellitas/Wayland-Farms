import "../migrate/env";
import { db, sql } from "../src/index";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";

/**
 * Reconcile the live Amazon catalog (Active Listings Report) against the
 * waylandfarms.com catalog (our DB): what's on both, Amazon-only, site-only, and
 * where prices diverge. Match is by normalized title (Amazon SKUs != our SKUs).
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-site-reconcile.ts
 */
const DL = join(process.env.HOME!, "Downloads");
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\(red\)/g, " ").replace(/[^a-z0-9 ]/g, " ")
  .replace(/\b(seeds?|seed|organic|heirloom|non|gmo|untreated|wayland|chiles|chile|chili|pepper|peppers|grown|in|ships?|the|usa|us|and|a|of|variety|pack|\d+)\b/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");

async function main() {
  // Amazon active listings
  const al = readFileSync(join(DL, "Active+Listings+Report_12-09-2026.txt"), "utf8").replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
  type Amz = { sku: string; title: string; price: number; channel: string; key: string };
  const amz: Amz[] = [];
  for (const line of al.slice(1)) { const c = line.split("\t"); const sku = (c[3] ?? "").trim(); if (!sku) continue; const title = decode((c[0] ?? "").trim()); amz.push({ sku, title, price: parseFloat(c[4] || "0") || 0, channel: /amazon/i.test(c[26] ?? "") ? "FBA" : "FBM", key: norm(title) }); }

  // Site catalog (enabled products + effective price)
  const prods = (await db.execute(sql`
    select p.name, p.slug, p.enabled, coalesce(p.price_from_cents, (select min(v.price_cents) from variants v where v.product_id = p.id)) as price_cents
    from products p`)) as any[];
  const site = prods.map((p) => ({ name: p.name as string, slug: p.slug as string, enabled: p.enabled as boolean, price: p.price_cents != null ? p.price_cents / 100 : null, key: norm(p.name) }));
  const siteByKey = new Map<string, typeof site>();
  for (const s of site) { if (!s.key) continue; const a = siteByKey.get(s.key) ?? []; a.push(s); siteByKey.set(s.key, a); }

  const out: string[][] = [["Status", "AmazonSKU", "AmazonTitle", "AmazonPrice", "Channel", "SiteProduct", "SiteEnabled", "SitePrice", "PriceDelta(Amz-Site)", "Note"]];
  const matchedSiteKeys = new Set<string>();
  let matched = 0, amazonOnly = 0, priceGaps = 0;
  for (const a of amz) {
    const m = siteByKey.get(a.key)?.[0];
    if (m) {
      matched++; matchedSiteKeys.add(a.key);
      const delta = m.price != null ? a.price - m.price : null;
      if (delta != null && Math.abs(delta) >= 1) priceGaps++;
      out.push(["BOTH", a.sku, a.title, a.price.toFixed(2), a.channel, m.name, m.enabled ? "yes" : "disabled", m.price != null ? m.price.toFixed(2) : "", delta != null ? delta.toFixed(2) : "", !m.enabled ? "on Amazon but DISABLED on site" : (delta != null && Math.abs(delta) >= 1 ? "price gap" : "")]);
    } else {
      amazonOnly++;
      out.push(["AMAZON_ONLY", a.sku, a.title, a.price.toFixed(2), a.channel, "", "", "", "", "sold on Amazon, not found on site"]);
    }
  }
  // Site products with no Amazon listing (enabled only = real candidates to list)
  let siteOnly = 0;
  for (const s of site) { if (!s.enabled || !s.key || matchedSiteKeys.has(s.key)) continue; siteOnly++; out.push(["SITE_ONLY", "", "", "", "", s.name, "yes", s.price != null ? s.price.toFixed(2) : "", "", "on site, not on Amazon"]); }

  writeFileSync(join(DL, "amazon-site-reconcile.csv"), out.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"));
  console.log(`Amazon active listings: ${amz.length} | site products: ${site.length} (${site.filter((s) => s.enabled).length} enabled)`);
  console.log(`BOTH: ${matched} (price gap >= $1: ${priceGaps}) | AMAZON_ONLY: ${amazonOnly} | SITE_ONLY (enabled, not on Amazon): ${siteOnly}`);
  console.log(`\nTop 12 price gaps (Amazon vs site):`);
  const gaps = out.slice(1).filter((r) => r[0] === "BOTH" && r[8] && Math.abs(parseFloat(r[8]!)) >= 1).sort((a, b) => Math.abs(parseFloat(b[8]!)) - Math.abs(parseFloat(a[8]!))).slice(0, 12);
  for (const g of gaps) console.log(`  Amz $${g[3]} vs site $${g[7]} (${parseFloat(g[8]!) > 0 ? "+" : ""}${g[8]})  ${g[2]?.slice(0, 44)}`);
  console.log(`\nWrote amazon-site-reconcile.csv`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
