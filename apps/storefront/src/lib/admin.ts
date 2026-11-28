import { db, sql } from "@wayland/db";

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
};

/** All products with lifetime sales (from imported orders) + derived source. */
export async function getAdminProducts(): Promise<AdminProduct[]> {
  const rows = (await db.execute(sql`
    select p.id, p.name, p.sku, p.slug, p.enabled, p.supplier,
           coalesce(p.price_from_cents, 0)::int as price,
           coalesce(s.units, 0)::int as units,
           coalesce(s.rev, 0)::int as rev,
           (select pi.url from product_images pi where pi.product_id = p.id order by pi.position limit 1) as image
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
    price: number;
    units: number;
    rev: number;
    image: string | null;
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
    };
  });
}

// Revenue counts paid (and partially-refunded) orders, net of refunds. "Today"
// and the daily chart use America/New_York day boundaries (US storefront);
// 7/30-day figures are rolling windows.
const TZ = "America/New_York";
const PAID = sql`payment_status in ('paid','partially_refunded')`;

export type Dashboard = {
  kpis: { revToday: number; nToday: number; rev7: number; n7: number; rev30: number; n30: number };
  spark: { label: string; rev: number }[];
  needsFulfillment: {
    count: number;
    orders: { id: string; orderNumber: number; email: string; totalCents: number; fulfillmentStatus: string; createdAt: Date }[];
  };
  stock: { oos: number; low: number; items: { id: string; name: string; slug: string; sku: string; stock: number; waiting: number }[] };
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
        count(*) filter (where created_at >= now() - interval '30 days')::int n_30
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
      select id, order_number, email, total_cents, fulfillment_status, created_at
      from orders where fulfillment_status in ('awaiting_processing','processing')
      order by created_at asc limit 8`),
    db.execute(sql`select count(*)::int n from orders where fulfillment_status in ('awaiting_processing','processing')`),
    db.execute(sql`
      select count(*) filter (where v.stock = 0)::int oos,
             count(*) filter (where v.stock between 1 and 5)::int low
      from variants v join products p on p.id = v.product_id where p.enabled = true`),
    db.execute(sql`
      select p.id, p.name, p.slug, p.sku, v.stock::int stock,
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
    },
    spark: (sparkRows as unknown as { label: string; rev: number }[]),
    needsFulfillment: {
      count: Number(nf),
      orders: (nfOrders as unknown as { id: string; order_number: number; email: string; total_cents: number; fulfillment_status: string; created_at: string }[]).map((o) => ({
        id: o.id, orderNumber: o.order_number, email: o.email,
        totalCents: o.total_cents, fulfillmentStatus: o.fulfillment_status, createdAt: new Date(o.created_at),
      })),
    },
    stock: {
      oos: Number(sc.oos), low: Number(sc.low),
      items: (stockItems as unknown as { id: string; name: string; slug: string; sku: string; stock: number; waiting: number }[]),
    },
    topSellers: (top as unknown as { id: string; name: string; slug: string; units: number; rev: number }[]).map((t) => ({
      id: t.id, name: t.name, slug: t.slug, units: t.units, revCents: t.rev,
    })),
  };
}
