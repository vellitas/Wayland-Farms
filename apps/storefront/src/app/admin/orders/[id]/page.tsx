import Link from "next/link";
import { notFound } from "next/navigation";
import { db, eq, sql, schema } from "@wayland/db";
import { formatPrice, itemTitle } from "@/lib/format";
import { parseTracking } from "@/lib/tracking";
import { logAudit } from "@/lib/audit";
import { orderDisplay } from "@/lib/order-number";
import { FulfillmentForm } from "./fulfillment-form";
import { LabelPanel } from "./label-panel";
import { DeleteOrder } from "./delete-order";
import { AddressForm } from "./address-form";

export const dynamic = "force-dynamic";

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = await db.query.orders.findFirst({
    where: eq(schema.orders.id, id),
    with: { items: true, customer: true },
  });
  if (!order) notFound();
  await logAudit("view_order", { target: order.id, detail: order.channel });

  const pids = [...new Set(order.items.map((i) => i.productId).filter((p): p is string => !!p))];
  const bundleParts = new Map<string, { name: string; sku: string; quantity: number }[]>();
  if (pids.length) {
    const rows = (await db.execute(sql`
      select bc.bundle_product_id bid, cp.name, cp.sku, bc.quantity q
      from bundle_components bc join products cp on cp.id = bc.component_product_id
      where bc.bundle_product_id in (${sql.join(pids.map((p) => sql`${p}`), sql`, `)})
      order by bc.position`)) as unknown as { bid: string; name: string; sku: string; q: number }[];
    for (const r of rows) { const arr = bundleParts.get(r.bid) ?? []; arr.push({ name: r.name, sku: r.sku, quantity: r.q }); bundleParts.set(r.bid, arr); }
  }

  const addr = order.shippingAddress;

  return (
    <div className="max-w-4xl">
      <Link href="/admin/orders" className="text-sm text-stone hover:text-moss">← All orders</Link>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold text-forest">Order {orderDisplay(order)}</h1>
        <div className="flex items-center gap-4">
          <span className="text-sm text-stone">
            {order.createdAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
          </span>
          <Link href={`/admin/orders/${order.id}/print`} className="rounded-full border border-moss px-4 py-1.5 text-sm font-medium text-moss-600 transition hover:bg-moss hover:text-cream">
            Print packing slip
          </Link>
        </div>
      </div>

      {order.trackingNumber && (
        <p className="mt-2 text-sm text-stone">
          Tracking:{" "}
          {parseTracking(order.trackingNumber).map((t, i) => (
            <span key={t.number}>
              {i > 0 ? ", " : ""}
              <a href={t.url} target="_blank" rel="noopener noreferrer" className="font-medium text-moss hover:underline">{t.carrier}: {t.number}</a>
            </span>
          ))}
          {order.shippingMethod ? ` · ${order.shippingMethod}` : ""}
        </p>
      )}

      <div className="mt-6 grid gap-6 md:grid-cols-[1.4fr_1fr]">
        {/* Items + totals */}
        <div className="space-y-6">
          <section className="rounded-xl border border-sand bg-white p-5">
            <h2 className="font-medium text-forest">Items</h2>
            <ul className="mt-3 divide-y divide-sand">
              {order.items.map((it) => (
                <li key={it.id} className="flex justify-between gap-4 py-2.5 text-sm">
                  <div>
                    <p className="font-medium text-ink">{itemTitle(it.name)}</p>
                    <p className="text-xs text-stone">{it.sku} · {it.quantity} × {formatPrice(it.unitPriceCents)}</p>
                    {it.productId && bundleParts.has(it.productId) && (
                      <ul className="mt-1 space-y-0.5 text-xs text-stone">
                        {bundleParts.get(it.productId)!.map((c) => (
                          <li key={c.sku}>• {c.quantity * it.quantity} × {c.name}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <span className="font-medium">{formatPrice(it.unitPriceCents * it.quantity)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-1.5 border-t border-sand pt-4 text-sm">
              <Row label="Subtotal" value={formatPrice(order.subtotalCents)} />
              {order.discountCents > 0 && <Row label="Discount" value={`−${formatPrice(order.discountCents)}`} />}
              <Row label="Shipping" value={formatPrice(order.shippingCents)} />
              <Row label="Tax" value={formatPrice(order.taxCents)} />
              <Row label="Total" value={formatPrice(order.totalCents)} bold />
              {order.refundedCents > 0 && <Row label="Refunded" value={`−${formatPrice(order.refundedCents)}`} />}
            </dl>
          </section>

          <AddressForm
            orderId={order.id}
            email={order.email}
            initial={{ name: order.shippingName ?? undefined, ...(addr ?? {}) }}
            labelBought={!!order.shippingLabelUrl}
          />
        </div>

        {/* Fulfillment + label controls */}
        <div className="space-y-6">
          <LabelPanel
            orderId={order.id}
            labelUrl={order.shippingLabelUrl}
            tracking={order.trackingNumber}
            labelService={order.shippingLabelService}
            customerMethod={order.shippingMethod}
            paidCents={order.shippingCents}
          />
          <FulfillmentForm
            orderId={order.id}
            initial={{
              fulfillmentStatus: order.fulfillmentStatus,
              paymentStatus: order.paymentStatus,
              trackingNumber: order.trackingNumber ?? "",
              shippingMethod: order.shippingMethod ?? "",
              staffNote: order.staffNote ?? "",
            }}
          />
        </div>
      </div>

      <div className="mt-10">
        <DeleteOrder orderId={order.id} />
      </div>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-semibold text-ink" : "text-stone"}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
