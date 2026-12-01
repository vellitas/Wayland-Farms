import Link from "next/link";
import { db, desc, eq, inArray, schema, sql } from "@wayland/db";
import { formatPrice } from "@/lib/format";
import { fulfillmentLabel, OPEN_FULFILLMENT, paymentLabel } from "@/lib/order-status";
import { orderDisplay } from "@/lib/order-number";

export const dynamic = "force-dynamic";

const FILTERS = [
  { key: "open", label: "Needs processing" },
  { key: "shipped", label: "Shipped" },
  { key: "all", label: "All" },
];

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const status = (await searchParams).status ?? "open";

  const where =
    status === "open"
      ? inArray(schema.orders.fulfillmentStatus, OPEN_FULFILLMENT as never[])
      : status === "shipped"
        ? eq(schema.orders.fulfillmentStatus, "shipped")
        : undefined;

  const [orders, openCount] = await Promise.all([
    db.query.orders.findMany({
      where,
      orderBy: desc(schema.orders.createdAt),
      limit: 200,
      columns: {
        id: true,
        orderNumber: true,
        displayNumber: true,
        email: true,
        paymentStatus: true,
        fulfillmentStatus: true,
        totalCents: true,
        trackingNumber: true,
        createdAt: true,
      },
    }),
    db.execute(
      sql`select count(*)::int n from orders where fulfillment_status in ('awaiting_processing','processing')`,
    ),
  ]);

  const needsProcessing = Number((openCount as unknown as { n: number }[])[0]?.n ?? 0);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold text-forest">Orders</h1>
        {needsProcessing > 0 && (
          <span className="rounded-full bg-clay/10 px-3 py-1 text-sm font-medium text-clay">
            {needsProcessing} need processing
          </span>
        )}
      </div>

      <div className="mt-5 flex gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={`/admin/orders?status=${f.key}`}
            className={`rounded-full px-4 py-1.5 text-sm transition ${
              status === f.key ? "bg-forest text-cream" : "border border-sand text-ink/80 hover:border-forest"
            }`}
          >
            {f.label}
          </Link>
        ))}
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-sand bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-sand text-left text-xs uppercase tracking-wide text-stone">
              <th className="px-4 py-2.5">Order</th>
              <th className="px-2 py-2.5">Date</th>
              <th className="px-2 py-2.5">Customer</th>
              <th className="px-2 py-2.5">Payment</th>
              <th className="px-2 py-2.5">Fulfillment</th>
              <th className="px-4 py-2.5 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="border-b border-sand/60 last:border-0 hover:bg-cream/50">
                <td className="px-4 py-2">
                  <Link href={`/admin/orders/${o.id}`} className="font-medium text-forest hover:text-moss">
                    {orderDisplay(o)}
                  </Link>
                </td>
                <td className="px-2 py-2 text-stone">
                  {o.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                </td>
                <td className="px-2 py-2 text-stone">{o.email}</td>
                <td className="px-2 py-2">{paymentLabel(o.paymentStatus)}</td>
                <td className="px-2 py-2">
                  <span className={OPEN_FULFILLMENT.includes(o.fulfillmentStatus) ? "text-clay" : "text-stone"}>
                    {fulfillmentLabel(o.fulfillmentStatus)}
                  </span>
                  {o.trackingNumber && <span className="ml-1 text-xs text-stone">· tracked</span>}
                </td>
                <td className="px-4 py-2 text-right font-medium">{formatPrice(o.totalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {orders.length === 0 && (
        <p className="mt-4 text-center text-stone">No orders in this view.</p>
      )}
    </div>
  );
}
