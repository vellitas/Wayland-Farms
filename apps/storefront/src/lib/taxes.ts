import { db, sql } from "@wayland/db";
import { CATEGORY_LABELS, CATEGORY_LINE, type ScheduleFCategory } from "./schedule-f";

/**
 * Year-end Schedule F purchase totals. Counts approved purchases (on_order or
 * received, not drafts/cancelled) by the year they were placed. Item line totals
 * roll up by Schedule F category; order-level shipping folds into Freight (line 18)
 * since inbound shipping and postage are freight; sales tax paid is surfaced
 * separately so it can be added to item cost at filing time.
 */

export type CategoryTotal = { category: ScheduleFCategory; label: string; line: string; totalCents: number };
export type VendorTotal = { vendorName: string; totalCents: number };
export type ReportLine = { date: string; vendor: string; description: string; category: string; line: string; quantity: number; amountCents: number };

export type ScheduleFReport = {
  year: number;
  years: number[];
  categories: CategoryTotal[];
  shippingCents: number;
  taxCents: number;
  vendors: VendorTotal[];
  lines: ReportLine[];
  grandTotalCents: number;
};

const APPROVED = sql`status in ('on_order', 'received')`;

export async function getReportYears(): Promise<number[]> {
  const rows = (await db.execute(sql`select distinct extract(year from placed_at)::int y from purchase_orders where ${APPROVED} order by y desc`)) as unknown as { y: number }[];
  return rows.map((r) => r.y);
}

export async function getScheduleFReport(year: number): Promise<ScheduleFReport> {
  const years = await getReportYears();

  const catRows = (await db.execute(sql`
    select i.schedule_f_category cat, sum(i.quantity * i.unit_price_cents)::int total
    from purchase_order_items i join purchase_orders o on o.id = i.purchase_order_id
    where ${APPROVED} and extract(year from o.placed_at) = ${year}
    group by i.schedule_f_category`)) as unknown as { cat: string | null; total: number }[];

  const ship = (await db.execute(sql`select coalesce(sum(shipping_cents),0)::int s, coalesce(sum(tax_cents),0)::int t from purchase_orders where ${APPROVED} and extract(year from placed_at) = ${year}`)) as unknown as { s: number; t: number }[];
  const shippingCents = ship[0]?.s ?? 0;
  const taxCents = ship[0]?.t ?? 0;

  // Roll item sums into a category map, then fold order-level shipping into freight.
  const totals = new Map<ScheduleFCategory, number>();
  for (const r of catRows) {
    const c = (r.cat ?? "other") as ScheduleFCategory;
    totals.set(c, (totals.get(c) ?? 0) + (r.total ?? 0));
  }
  if (shippingCents > 0) totals.set("freight", (totals.get("freight") ?? 0) + shippingCents);

  const categories: CategoryTotal[] = [...totals.entries()]
    .map(([category, totalCents]) => ({ category, totalCents, label: CATEGORY_LABELS[category], line: CATEGORY_LINE[category] }))
    .sort((a, b) => b.totalCents - a.totalCents);

  const vendorRows = (await db.execute(sql`
    select vendor_name, sum(total_cents + shipping_cents + tax_cents)::int total
    from purchase_orders where ${APPROVED} and extract(year from placed_at) = ${year}
    group by vendor_name order by total desc`)) as unknown as { vendor_name: string; total: number }[];
  const vendors: VendorTotal[] = vendorRows.map((v) => ({ vendorName: v.vendor_name, totalCents: v.total }));

  const lineRows = (await db.execute(sql`
    select o.placed_at, o.vendor_name, i.description, i.schedule_f_category cat, i.quantity, (i.quantity * i.unit_price_cents)::int amount
    from purchase_order_items i join purchase_orders o on o.id = i.purchase_order_id
    where ${APPROVED} and extract(year from o.placed_at) = ${year}
    order by o.placed_at, o.vendor_name`)) as unknown as { placed_at: string; vendor_name: string; description: string; cat: string | null; quantity: number; amount: number }[];
  const lines: ReportLine[] = lineRows.map((r) => {
    const c = (r.cat ?? "other") as ScheduleFCategory;
    return { date: r.placed_at, vendor: r.vendor_name, description: r.description, category: CATEGORY_LABELS[c], line: CATEGORY_LINE[c], quantity: r.quantity, amountCents: r.amount };
  });

  const grandTotalCents = categories.reduce((s, c) => s + c.totalCents, 0) + taxCents;

  return { year, years, categories, shippingCents, taxCents, vendors, lines, grandTotalCents };
}
