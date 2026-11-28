import { db, desc, schema } from "@wayland/db";
import { formatPrice } from "@/lib/format";

export const dynamic = "force-dynamic";

const PAY_LABEL: Record<string, string> = {
  paid: "Paid",
  awaiting_payment: "Awaiting payment",
  cancelled: "Cancelled",
  refunded: "Refunded",
  partially_refunded: "Part. refunded",
  incomplete: "Incomplete",
};

export default async function AdminOrdersPage() {
  const orders = await db.query.orders.findMany({
    orderBy: desc(schema.orders.createdAt),
    limit: 100,
    columns: {
      id: true,
      orderNumber: true,
      email: true,
      paymentStatus: true,
      fulfillmentStatus: true,
      totalCents: true,
      createdAt: true,
    },
  });

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold text-forest">Orders</h1>
      <p className="mt-1 text-sm text-stone">Most recent 100 orders.</p>

      <div className="mt-6 overflow-hidden rounded-xl border border-sand bg-white">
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
                <td className="px-4 py-2 font-medium text-forest">#{o.orderNumber}</td>
                <td className="px-2 py-2 text-stone">
                  {o.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                </td>
                <td className="px-2 py-2 text-stone">{o.email}</td>
                <td className="px-2 py-2">{PAY_LABEL[o.paymentStatus] ?? o.paymentStatus}</td>
                <td className="px-2 py-2 capitalize text-stone">{o.fulfillmentStatus.replace(/_/g, " ")}</td>
                <td className="px-4 py-2 text-right font-medium">{formatPrice(o.totalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
