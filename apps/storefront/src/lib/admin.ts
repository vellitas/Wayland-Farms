import { db, sql } from "@wayland/db";
import { computeMargin } from "./economics";
import { getPricingSuggestions } from "./pricing";

/** Friendly supplier/source names for known SKU prefixes (your #13). */
const SOURCE_NAMES: Record<string, string> = {
  SS: "Seed Savers",
  HM: "High Mowing",
  WC: "Wayland Chiles",
  WCJ: "Wayland Chiles",
  TL: "True Leaf",
  COLL: "Collection",
  POW: "Value-add",
};

export function skuSource(sku: string): { code: string; name: string } {
  const code = (sku.split(".")[0] ?? "").toUpperCase().replace(/[^A-Z]/g, "") || "-";
  return { code, name: SOURCE_NAMES[code] ?? code };
}

export type AdminProduct = {
  id: string;
  name: string;
  sku: string;
  slug: string;
  enabled: boolean;
  priceCents: number;
  image: string | null;
  units: number;
  revenueCents: number;
  source: string;
  sourceCode: string;
  latinName: string | null;
  category: string | null;
};

/** All products with lifetime sales (from imported orders) + derived source. */
export async function getAdminProducts(): Promise<AdminProduct[]> {
  const rows = (await db.execute(sql`
    select p.id, p.name, p.sku, p.slug, p.enabled, p.supplier, p.latin_name,
           coalesce(p.price_from_cents, 0)::int as price,
           coalesce(s.units, 0)::int as units,
           coalesce(s.rev, 0)::int as rev,
           (select pi.url from product_images pi where pi.product_id = p.id order by pi.position limit 1) as image,
           (select c.name from product_categories pc join categories c on c.id = pc.category_id where pc.product_id = p.id order by c.position limit 1) as category
    from products p
    left join (
      select product_id, sum(quantity) as units, sum(quantity * unit_price_cents) as rev
      from order_items where product_id is not null group by product_id
    ) s on s.product_id = p.id
    order by s.rev desc nulls last, p.name
  `)) as unknown as {
    id: string;
    name: string;
    sku: string;
    slug: string;
    enabled: boolean;
    supplier: string | null;
    latin_name: string | null;
    price: number;
    units: number;
    rev: number;
    image: string | null;
    category: string | null;
  }[];

  return rows.map((r) => {
    const src = skuSource(r.sku);
    return {
      id: r.id,
      name: r.name,
      sku: r.sku,
      slug: r.slug,
      enabled: r.enabled,
      priceCents: r.price,
      image: r.image,
      units: r.units,
      revenueCents: r.rev,
      source: r.supplier ?? src.name, // stored supplier, falling back to legacy SKU prefix
      sourceCode: src.code,
      latinName: r.latin_name,
      category: r.category,
    };
  });
}

// Revenue counts paid (and partially-refunded) orders, net of refunds. "Today"
// and the daily chart use America/New_York day boundaries (US storefront);
// 7/30-day figures are rolling windows.
const TZ = "America/New_York";
const PAID = sql`payment_status in ('paid','partially_refunded')`;

export type Dashboard = {
  kpis: { revToday: number; nToday: number; rev7: number; n7: number; rev30: number; n30: number; nAll: number; revAll: number };
  spark: { label: string; rev: number }[];
  needsFulfillment: {
    count: number;
    orders: { id: string; orderNumber: number; displayNumber: string | null; email: string; totalCents: number; fulfillmentStatus: string; createdAt: Date }[];
  };
  stock: { oos: number; low: number; items: { id: string; name: string; slug: string; sku: string; stock: number; waiting: number; supplierUrl: string | null }[] };
  topSellers: { id: string; name: string; slug: string; units: number; revCents: number }[];
};

export async function getDashboard(): Promise<Dashboard> {
  const [kpiRows, sparkRows, nfOrders, nfCount, stockCount, stockItems, top] = await Promise.all([
    db.execute(sql`
      select
        coalesce(sum(net) filter (where et_date = cur_date), 0)::int rev_today,
        count(*) filter (where et_date = cur_date)::int n_today,
        coalesce(sum(net) filter (where created_at >= now() - interval '7 days'), 0)::int rev_7,
        count(*) filter (where created_at >= now() - interval '7 days')::int n_7,
        coalesce(sum(net) filter (where created_at >= now() - interval '30 days'), 0)::int rev_30,
        count(*) filter (where created_at >= now() - interval '30 days')::int n_30,
        count(*)::int n_all,
        coalesce(sum(net), 0)::int rev_all
      from (
        select created_at, (total_cents - refunded_cents) net,
               (created_at at time zone ${TZ})::date et_date,
               (now() at time zone ${TZ})::date cur_date
        from orders where ${PAID}
      ) t`),
    db.execute(sql`
      select to_char(d::date, 'Mon DD') label, coalesce(sum(t.net), 0)::int rev
      from generate_series(
        (now() at time zone ${TZ})::date - interval '13 days',
        (now() at time zone ${TZ})::date,
        interval '1 day'
      ) d
      left join (
        select (created_at at time zone ${TZ})::date et_date, (total_cents - refunded_cents) net
        from orders where ${PAID}
      ) t on t.et_date = d::date
      group by d order by d`),
    db.execute(sql`
      select id, order_number, display_number, email, total_cents, fulfillment_status, created_at
      from orders where fulfillment_status in ('awaiting_processing','processing')
      order by created_at asc limit 8`),
    db.execute(sql`select count(*)::int n from orders where fulfillment_status in ('awaiting_processing','processing')`),
    db.execute(sql`
      select count(*) filter (where v.stock = 0)::int oos,
             count(*) filter (where v.stock between 1 and 5)::int low
      from variants v join products p on p.id = v.product_id where p.enabled = true`),
    db.execute(sql`
      select p.id, p.name, p.slug, p.sku, v.stock::int stock, p.supplier_url as "supplierUrl",
        (select count(*)::int from stock_notifications sn where sn.product_id = p.id and sn.notified_at is null) waiting
      from variants v join products p on p.id = v.product_id
      where p.enabled = true and v.stock <= 5
      order by waiting desc, v.stock, p.name limit 12`),
    db.execute(sql`
      select p.id, p.name, p.slug, sum(oi.quantity)::int units,
             sum(oi.quantity * oi.unit_price_cents)::int rev
      from order_items oi
      join orders o on o.id = oi.order_id and o.created_at >= now() - interval '30 days' and ${PAID}
      join products p on p.id = oi.product_id
      group by p.id order by units desc, rev desc limit 5`),
  ]);

  const k = (kpiRows as unknown as Record<string, number>[])[0] ?? {};
  const nf = (nfCount as unknown as { n: number }[])[0]?.n ?? 0;
  const sc = (stockCount as unknown as { oos: number; low: number }[])[0] ?? { oos: 0, low: 0 };

  return {
    kpis: {
      revToday: k.rev_today ?? 0, nToday: k.n_today ?? 0,
      rev7: k.rev_7 ?? 0, n7: k.n_7 ?? 0,
      rev30: k.rev_30 ?? 0, n30: k.n_30 ?? 0,
      nAll: k.n_all ?? 0, revAll: k.rev_all ?? 0,
    },
    spark: (sparkRows as unknown as { label: string; rev: number }[]),
    needsFulfillment: {
      count: Number(nf),
      orders: (nfOrders as unknown as { id: string; order_number: number; display_number: string | null; email: string; total_cents: number; fulfillment_status: string; created_at: string }[]).map((o) => ({
        id: o.id, orderNumber: o.order_number, displayNumber: o.display_number, email: o.email,
        totalCents: o.total_cents, fulfillmentStatus: o.fulfillment_status, createdAt: new Date(o.created_at),
      })),
    },
    stock: {
      oos: Number(sc.oos), low: Number(sc.low),
      items: (stockItems as unknown as { id: string; name: string; slug: string; sku: string; stock: number; waiting: number; supplierUrl: string | null }[]),
    },
    topSellers: (top as unknown as { id: string; name: string; slug: string; units: number; rev: number }[]).map((t) => ({
      id: t.id, name: t.name, slug: t.slug, units: t.units, revCents: t.rev,
    })),
  };
}

// ---- unit economics -------------------------------------------------------

export type MarginRow = {
  id: string;
  name: string;
  slug: string;
  priceCents: number;
  costCents: number | null;
  siteUnits: number; // Wayland website (order history)
  amazonUnits: number; // Amazon FBA + FBM
  units: number; // combined total demand
  marginCents: number;
  marginPct: number;
  known: boolean;
};

export async function getMargins(): Promise<{
  rows: MarginRow[];
  summary: {
    sellers: number; costed: number; belowCost: number; avgMarginPct: number;
    siteUnits: number; amazonUnits: number; totalUnits: number;
  };
}> {
  const data = (await db.execute(sql`
    select p.id, p.name, p.slug,
      coalesce(p.price_from_cents, v.price_cents, 0)::int price,
      v.cost_cents,
      coalesce(s.units, 0)::int site_units,
      coalesce(p.amazon_units, 0)::int amazon_units
    from products p
    join variants v on v.product_id = p.id
    left join (select product_id, sum(quantity) units from order_items group by product_id) s on s.product_id = p.id
    where p.enabled = true
    order by (coalesce(s.units,0) + coalesce(p.amazon_units,0)) desc nulls last, p.name`)) as unknown as {
    id: string; name: string; slug: string; price: number; cost_cents: number | null; site_units: number; amazon_units: number;
  }[];

  const rows: MarginRow[] = data.map((r) => {
    const m = computeMargin(r.price, r.cost_cents);
    return {
      id: r.id, name: r.name, slug: r.slug, priceCents: r.price, costCents: r.cost_cents,
      siteUnits: r.site_units, amazonUnits: r.amazon_units, units: r.site_units + r.amazon_units,
      marginCents: m.marginCents, marginPct: m.marginPct, known: m.known,
    };
  });

  const sold = rows.filter((r) => r.units > 0);
  const soldKnown = sold.filter((r) => r.known);
  const avgMarginPct = soldKnown.length ? soldKnown.reduce((s, r) => s + r.marginPct, 0) / soldKnown.length : 0;
  return {
    rows,
    summary: {
      sellers: sold.length,
      costed: sold.filter((r) => r.known).length,
      belowCost: soldKnown.filter((r) => r.marginCents < 0).length,
      avgMarginPct,
      siteUnits: rows.reduce((s, r) => s + r.siteUnits, 0),
      amazonUnits: rows.reduce((s, r) => s + r.amazonUnits, 0),
      totalUnits: rows.reduce((s, r) => s + r.units, 0),
    },
  };
}

// ---- advertising readiness ------------------------------------------------
// Advertise where you have margin, proven demand, and stock. A product's margin
// is the most you can pay to acquire a sale (max CPA); breakeven ROAS is price
// divided by margin.

export type AdCandidate = {
  id: string;
  name: string;
  slug: string;
  priceCents: number;
  marginCents: number;
  marginPct: number;
  units: number;
  stock: number;
  maxCpaCents: number;
  breakevenRoas: number;
};

export async function getAdvertising(): Promise<{
  candidates: AdCandidate[];
  summary: { costed: number; candidates: number; suggestedTestBudgetCents: number };
}> {
  const data = (await db.execute(sql`
    select p.id, p.name, p.slug,
      coalesce(p.price_from_cents, v.price_cents, 0)::int price,
      v.cost_cents,
      v.stock::int stock,
      coalesce(s.units, 0)::int units
    from products p join variants v on v.product_id = p.id
    left join (select product_id, sum(quantity) units from order_items group by product_id) s on s.product_id = p.id
    where p.enabled = true`)) as unknown as {
    id: string; name: string; slug: string; price: number; cost_cents: number | null; stock: number; units: number;
  }[];

  const enriched = data.map((r) => {
    const m = computeMargin(r.price, r.cost_cents);
    return { ...r, known: m.known, marginCents: m.marginCents, marginPct: m.marginPct };
  });

  const candidates: AdCandidate[] = enriched
    .filter((r) => r.known && r.marginCents > 0 && r.stock > 0 && r.units > 0 && r.marginPct >= 0.25)
    .map((r) => ({
      id: r.id, name: r.name, slug: r.slug, priceCents: r.price,
      marginCents: r.marginCents, marginPct: r.marginPct, units: r.units, stock: r.stock,
      maxCpaCents: r.marginCents, breakevenRoas: r.marginCents > 0 ? r.price / r.marginCents : 0,
    }))
    // Rank by margin weighted by proven demand.
    .sort((a, b) => b.marginCents * Math.log(1 + b.units) - a.marginCents * Math.log(1 + a.units));

  // A conservative starting budget: roughly 3x the max CPA of the top candidates.
  const topCpa = candidates.slice(0, 10).reduce((s, c) => s + c.maxCpaCents, 0);
  return {
    candidates,
    summary: {
      costed: enriched.filter((r) => r.known).length,
      candidates: candidates.length,
      suggestedTestBudgetCents: Math.round(topCpa * 3),
    },
  };
}

// ---- business manager: ranked weekly action queue ------------------------
// Each item is a recommendation with a reason and a link to act (propose + approve;
// nothing changes automatically). Lower priority number = more urgent.

export type ManagerAction = {
  category: "Fulfillment" | "Restock" | "Catalog" | "Low stock" | "Marketing" | "Finance";
  priority: number;
  title: string;
  detail: string;
  href: string;
};

// Flag a payment-processor re-evaluation once trailing-12-month card volume is
// large enough that interchange-plus (e.g. Helcim) could save more than the
// switching cost (rebuild + a replacement tax service) would eat. ~0.4% of
// volume is the rough gross saving.
const PROCESSOR_REVIEW_ANNUAL_CENTS = 10_000_000; // $100k/yr

export async function getActionQueue(): Promise<ManagerAction[]> {
  const unitsSub = sql`left join (select product_id, sum(quantity) units from order_items group by product_id) s on s.product_id = p.id`;
  const [openO, waitlist, drafts, oosBest, lowBest, carts, seoIssues, noCost, belowCost, cardVol] = await Promise.all([
    db.execute(sql`select count(*)::int n, coalesce(floor(extract(epoch from now() - min(created_at)) / 86400), 0)::int oldest_days
      from orders where fulfillment_status in ('awaiting_processing','processing')`),
    db.execute(sql`
      select p.id, p.name,
        (select count(*) from stock_notifications sn where sn.product_id = p.id and sn.notified_at is null)::int waiting
      from products p join variants v on v.product_id = p.id
      where p.enabled = true and v.stock = 0
        and exists (select 1 from stock_notifications sn where sn.product_id = p.id and sn.notified_at is null)
      order by waiting desc limit 5`),
    db.execute(sql`select id, name from products
      where enabled = false and created_at > now() - interval '30 days' order by created_at desc limit 5`),
    db.execute(sql`
      select p.id, p.name, coalesce(s.units,0)::int units
      from products p join variants v on v.product_id = p.id ${unitsSub}
      where p.enabled = true and v.stock = 0 and coalesce(s.units,0) > 0
        and not exists (select 1 from stock_notifications sn where sn.product_id = p.id and sn.notified_at is null)
      order by units desc limit 5`),
    db.execute(sql`
      select p.id, p.name, v.stock::int stock, coalesce(s.units,0)::int units
      from products p join variants v on v.product_id = p.id ${unitsSub}
      where p.enabled = true and v.stock between 1 and 5 and coalesce(s.units,0) > 0
      order by units desc limit 5`),
    db.execute(sql`select count(*)::int n, coalesce(sum(amount_total_cents),0)::int cents
      from abandoned_carts where recovered_at is null and created_at > now() - interval '7 days'`),
    db.execute(sql`select count(distinct p.id)::int n from products p join order_items oi on oi.product_id = p.id
      where p.enabled = true and (
        p.seo_title is null or p.seo_title = '' or length(p.seo_title) > 60
        or p.seo_description is null or p.seo_description = '' or length(p.seo_description) > 160)`),
    db.execute(sql`select count(distinct p.id)::int n from products p
      join variants v on v.product_id = p.id join order_items oi on oi.product_id = p.id
      where p.enabled = true and v.cost_cents is null`),
    db.execute(sql`select count(distinct p.id)::int n from products p
      join variants v on v.product_id = p.id join order_items oi on oi.product_id = p.id
      where p.enabled = true and v.cost_cents is not null
        and (v.price_cents - v.cost_cents - 60 - round(v.price_cents * 0.029)) < 0`),
    db.execute(sql`select coalesce(sum(total_cents),0)::bigint cents
      from orders where payment_status in ('paid','partially_refunded')
        and created_at > now() - interval '365 days'`),
  ]);

  const a: ManagerAction[] = [];
  const o = (openO as unknown as { n: number; oldest_days: number }[])[0];
  if (o && o.n > 0) {
    a.push({
      category: "Fulfillment",
      priority: o.oldest_days >= 2 ? 1 : 3,
      title: `Fulfill ${o.n} order${o.n === 1 ? "" : "s"} awaiting processing`,
      detail: o.oldest_days > 0 ? `Oldest has waited ${o.oldest_days} day${o.oldest_days === 1 ? "" : "s"}.` : "Received today.",
      href: "/admin/orders?status=open",
    });
  }
  for (const r of waitlist as unknown as { id: string; name: string; waiting: number }[]) {
    a.push({ category: "Restock", priority: 2, title: `Restock ${r.name}`, detail: `${r.waiting} customer${r.waiting === 1 ? "" : "s"} on the back-in-stock list.`, href: `/admin/products/${r.id}/edit` });
  }
  for (const r of drafts as unknown as { id: string; name: string }[]) {
    a.push({ category: "Catalog", priority: 2, title: `Finish and enable ${r.name}`, detail: "New draft is ready to review: set stock and publish.", href: `/admin/products/${r.id}/edit` });
  }
  for (const r of oosBest as unknown as { id: string; name: string; units: number }[]) {
    a.push({ category: "Restock", priority: 4, title: `Restock ${r.name}`, detail: `Out of stock; sold ${r.units} all-time.`, href: `/admin/products/${r.id}/edit` });
  }
  for (const r of lowBest as unknown as { id: string; name: string; stock: number; units: number }[]) {
    a.push({ category: "Low stock", priority: 5, title: `Low stock: ${r.name}`, detail: `${r.stock} left; sold ${r.units} all-time.`, href: `/admin/products/${r.id}/edit` });
  }
  const c = (carts as unknown as { n: number; cents: number }[])[0];
  if (c && c.n > 0) {
    a.push({ category: "Marketing", priority: 6, title: `${c.n} cart${c.n === 1 ? "" : "s"} abandoned this week ($${(c.cents / 100).toFixed(0)})`, detail: "Recovery emails sent automatically. Review for patterns or a coupon.", href: "/admin/abandoned" });
  }
  const seo = (seoIssues as unknown as { n: number }[])[0];
  if (seo && seo.n > 0) {
    a.push({ category: "Marketing", priority: 7, title: `Optimize SEO on ${seo.n} selling product${seo.n === 1 ? "" : "s"}`, detail: "Missing or over-long titles and meta descriptions hurt search click-through.", href: "/admin/seo" });
  }
  const below = (belowCost as unknown as { n: number }[])[0];
  if (below && below.n > 0) {
    a.push({ category: "Catalog", priority: 1, title: `${below.n} product${below.n === 1 ? "" : "s"} sell below cost`, detail: "Price does not cover unit cost plus packaging and fees. Raise the price or the cost is wrong.", href: "/admin/margins" });
  }
  const nc = (noCost as unknown as { n: number }[])[0];
  if (nc && nc.n > 0) {
    a.push({ category: "Catalog", priority: 5, title: `Add unit costs to ${nc.n} selling product${nc.n === 1 ? "" : "s"}`, detail: "Enter costs to unlock margin tracking and advertising guidance.", href: "/admin/margins" });
  }
  // Payment processor re-evaluation. Below ~$100k/yr the fixed-fee floor of a
  // low AOV erases interchange-plus savings, and a switch costs a checkout
  // rebuild plus a replacement for Stripe Tax. Flag it only once the volume is
  // large enough that ~0.4% of revenue is worth that trouble.
  // Underpriced products: surface the proven-demand upside from the pricing engine.
  try {
    const pricing = await getPricingSuggestions();
    if (pricing.summary.proposals > 0) {
      const up = Math.round(pricing.summary.monthlyUpsideCents / 100);
      a.push({
        category: "Marketing",
        priority: 3,
        title: `${pricing.summary.proposals} product${pricing.summary.proposals === 1 ? "" : "s"} look underpriced`,
        detail: up > 0
          ? `Raising to target could add about $${up.toLocaleString()}/mo if volume holds. Review and approve each.`
          : "Review the suggested price raises and approve the ones you like.",
        href: "/admin/pricing",
      });
    }
  } catch {
    // Pricing is advisory; never let it break the action queue.
  }

  const vol = Number((cardVol as unknown as { cents: number | string }[])[0]?.cents ?? 0);
  if (vol >= PROCESSOR_REVIEW_ANNUAL_CENTS) {
    const saves = Math.round((vol * 0.004) / 100);
    a.push({
      category: "Finance",
      priority: 8,
      title: "Re-evaluate your payment processor",
      detail: `Card volume is about $${Math.round(vol / 100).toLocaleString()}/yr. Interchange-plus pricing (e.g. Helcim) could save roughly $${saves.toLocaleString()}/yr now, likely worth weighing against the switch cost and losing Stripe Tax.`,
      href: "/admin/margins",
    });
  }
  return a.sort((x, y) => x.priority - y.priority);
}
