import Link from "next/link";
import { notFound } from "next/navigation";
import { db, eq, sql, schema } from "@wayland/db";
import { formatPrice } from "@/lib/format";
import { orderDisplay } from "@/lib/order-number";
import QRCode from "qrcode";
import { BUSINESS_BRAND, BUSINESS_ADDRESS_LINES, BUSINESS_PHONE, SUPPORT_EMAIL, SITE_URL } from "@/lib/site";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

// Amazon listing titles cram the description after a " | " (or a line break). The
// packing slip only needs the title, so cut at the first separator. Our own clean
// names have no separator and pass through unchanged.
const packingTitle = (name: string) => (name.split(/\s*\|\s*|\r?\n/)[0] ?? name).trim();

export default async function PackingSlipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = await db.query.orders.findFirst({ where: eq(schema.orders.id, id), with: { items: true } });
  if (!order) notFound();

  // Pull-list for any bundle in the order: what seed packets to pack into it.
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
  const when = order.createdAt.toLocaleString("en-US", {
    timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit",
  });

  // Insert: QR to the opt-in landing (tagged by channel), driving buyers to claim 15%
  // off on our site, the compliant way to turn an Amazon sale into an owned-list subscriber.
  const growUrl = `${SITE_URL}/grow?src=${order.channel ?? "web"}`;
  const growQr = await QRCode.toDataURL(growUrl, { margin: 1, width: 320, errorCorrectionLevel: "M" });

  return (
    <div className="mx-auto max-w-[760px]">
      {/* Controls (hidden when printing) */}
      <div className="mb-6 flex items-center justify-between print:hidden">
        <Link href={`/admin/orders/${order.id}`} className="text-sm text-stone hover:text-moss">← Back to order</Link>
        <PrintButton />
      </div>

      {/* The slip */}
      <div className="rounded-lg border border-sand bg-white p-10 text-ink print:border-0 print:p-0">
        {/* Header */}
        <div className="flex items-start justify-between gap-8">
          <div>
            <p className="font-display text-xl font-semibold">{BUSINESS_BRAND}</p>
            <a href={SITE_URL} className="text-sm text-stone">waylandfarms.com/</a>
            <div className="mt-3 text-sm text-stone">
              {BUSINESS_ADDRESS_LINES.map((l) => <div key={l}>{l}</div>)}
            </div>
          </div>
          <div className="text-sm">
            <p className="font-semibold">Customer service</p>
            <p className="text-stone">{BUSINESS_PHONE}</p>
            <p className="text-stone">{SUPPORT_EMAIL}</p>
          </div>
        </div>

        <hr className="my-5 border-t border-ink/20" />

        {/* Date + ship-to + method */}
        <p className="text-sm font-semibold">{when}</p>
        <div className="mt-3 flex items-start justify-between gap-8">
          <div className="text-sm text-stone">
            {order.shippingName && <p className="font-medium text-ink">{order.shippingName}</p>}
            {addr && (
              <>
                <p>{[addr.street1, addr.street2].filter(Boolean).join(", ")}</p>
                <p>{[addr.city, addr.state, addr.postalCode].filter(Boolean).join(", ")}</p>
                {addr.country && <p>{addr.country}</p>}
              </>
            )}
            <p className="mt-1">{order.email}</p>
          </div>
          <div className="text-right text-sm text-stone">
            {order.shippingMethod && <p>Shipped via {order.shippingMethod}</p>}
            <p className="mt-1">Payment method Credit or debit card</p>
          </div>
        </div>

        <hr className="my-5 border-t border-ink/20" />

        {/* Order number */}
        <p className="font-semibold">Order {orderDisplay(order)}</p>

        {/* Items. The <thead> repeats on every printed page so continuation pages
            stay labeled; rows never split across a page break. */}
        <table className="mt-4 w-full text-sm">
          <thead className="border-b border-ink/20 text-xs uppercase tracking-wide text-stone">
            <tr>
              <th className="py-1.5 text-left font-medium">Order {orderDisplay(order)}</th>
              <th className="py-1.5 text-right font-medium">Qty</th>
              <th className="py-1.5 pl-6 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((it) => (
              <tr key={it.id} className="break-inside-avoid border-b border-sand/70">
                <td className="py-2.5">
                  <p className="font-semibold">{packingTitle(it.name)}</p>
                  <p className="text-xs text-stone">SKU : {it.sku}</p>
                  {it.productId && bundleParts.has(it.productId) && (
                    <div className="mt-1.5 rounded border border-ink/15 bg-ink/[0.03] p-2 text-xs">
                      <p className="font-medium">Pack this bundle:</p>
                      <ul className="mt-1 space-y-0.5">
                        {bundleParts.get(it.productId)!.map((c) => (
                          <li key={c.sku} className="flex gap-2">
                            <span>☐</span>
                            <span>{c.quantity * it.quantity} × {c.name} <span className="text-stone">({c.sku})</span></span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </td>
                <td className="py-2.5 text-right align-top text-stone">{it.quantity}</td>
                <td className="py-2.5 pl-6 text-right align-top font-semibold">{formatPrice(it.unitPriceCents * it.quantity)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals, kept together so they never split across pages. */}
        <table className="mt-4 w-full break-inside-avoid text-sm">
          <tbody>
            <TotalRow label="Items" value={formatPrice(order.subtotalCents)} />
            {order.discountCents > 0 && <TotalRow label="Discount" value={`−${formatPrice(order.discountCents)}`} />}
            {order.shippingCents > 0 && <TotalRow label="Shipping" value={formatPrice(order.shippingCents)} />}
            {order.taxCents > 0 && <TotalRow label="Tax" value={formatPrice(order.taxCents)} />}
            <TotalRow label="Total" value={formatPrice(order.totalCents)} bold />
          </tbody>
        </table>

        <p className="mt-10 break-inside-avoid text-center text-sm text-stone">Thank you for your order!</p>
      </div>

      {/* Insert card: prints on its own sheet to drop in the box. */}
      <div className="mt-8 break-inside-avoid rounded-lg border border-sand bg-white p-10 text-center text-ink print:mt-0 print:break-before-page print:border-0 print:p-0">
        <p className="font-display text-2xl font-semibold text-forest">Thanks for growing with {BUSINESS_BRAND}</p>
        <p className="mx-auto mt-2 max-w-sm text-sm text-stone">
          Untreated, non-GMO seed grown and shipped in the USA. Get <strong>15% off your first order</strong> on our site.
        </p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={growQr} alt="Scan for 15% off" width={160} height={160} className="mx-auto mt-5" />
        <p className="mt-3 text-sm font-medium text-forest">Scan to claim your code</p>
        <p className="mt-1 text-sm text-stone">or visit waylandfarms.com/grow</p>
        <p className="mx-auto mt-5 max-w-sm text-xs text-stone">Rare and heirloom chiles, tomatoes, and more. Save seeds, grow them out, and come back for the varieties you can't find anywhere else.</p>
      </div>
    </div>
  );
}

function TotalRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <tr>
      <td></td>
      <td className={`py-1 pr-6 text-right ${bold ? "font-semibold text-ink" : "text-stone"}`}>{label}</td>
      <td className={`py-1 text-right ${bold ? "font-semibold text-ink" : ""}`}>{value}</td>
    </tr>
  );
}
