import Link from "next/link";
import { getVendors, getOfferings, getProductsLite, getOfferingProposals } from "@/lib/sourcing";
import { getBuyPlan, type BuyPlan, type DeferredItem } from "@/lib/buy-plan";
import { formatPrice } from "@/lib/format";
import { SourcingManager } from "./sourcing-manager";
import { UnsourcedSuggestions } from "./unsourced-suggestions";

export const dynamic = "force-dynamic";

export default async function SourcingPage() {
  const [vendors, offerings, products, plan, proposals] = await Promise.all([
    getVendors(), getOfferings(), getProductsLite(), getBuyPlan(), getOfferingProposals(),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Sourcing</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          Every vendor offering, normalized to cost per 1,000 seeds, plus a buy plan that turns your
          restock needs into the fewest vendor orders that clear free shipping. Bulk and untreated
          are what you want; packets are flagged.
        </p>
      </div>

      <BuyPlanSection plan={plan} />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Vendors" value={String(vendors.length)} />
        <Stat label="Offerings" value={String(offerings.length)} />
        <Stat label="Bulk offerings" value={String(offerings.filter((o) => !o.isPacket && o.seedCount).length)} />
        <Stat label="Linked to catalog" value={String(offerings.filter((o) => o.productId).length)} />
      </div>

      <SourcingManager
        vendors={vendors.map((v) => ({ id: v.id, name: v.name, sellsByWeight: v.sellsByWeight, freeShipThresholdCents: v.freeShipThresholdCents, notes: v.notes }))}
        products={products}
        offerings={offerings}
        proposals={proposals}
      />
    </div>
  );
}

function BuyPlanSection({ plan }: { plan: BuyPlan }) {
  const items = plan.orders.flatMap((o) => o.items);
  const exactCount = items.filter((i) => i.exact).length;
  const proxyCount = items.length - exactCount;
  return (
    <section className="rounded-xl border border-moss/40 bg-moss/5 p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-medium text-forest">Buy plan</h2>
        {plan.totalCents > 0 && <span className="text-sm text-stone">Estimated total <strong className="text-ink">{formatPrice(plan.totalCents)}</strong></span>}
      </div>
      {items.length > 0 && (
        <p className="mt-1 text-xs text-stone">
          <span className="font-medium text-moss-600">{exactCount} exact</span> (order as shown)
          {proxyCount > 0 && <> · <span className="font-medium text-ink">{proxyCount} proxy</span> (same species, different cultivar — confirm the exact variety at the vendor before ordering)</>}
        </p>
      )}

      {plan.candidates === 0 ? (
        <p className="mt-2 text-sm text-stone">Nothing needs restocking right now. Varieties that run low with real demand will show up here with the best bulk source to reorder. 🌱</p>
      ) : plan.orders.length === 0 ? (
        <p className="mt-2 text-sm text-stone">
          {plan.candidates} variet{plan.candidates === 1 ? "y needs" : "ies need"} restocking, but none have a bulk source linked yet. Link offerings to products below (or import some) to build the plan.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {plan.orders.map((o) => (
            <div key={o.vendorId} className="rounded-lg border border-sand bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-forest">{o.vendorName}</span>
                <span className="text-sm">
                  <strong className="text-ink">{formatPrice(o.subtotalCents)}</strong>
                  {o.freeShipThresholdCents == null ? (
                    <span className="ml-2 text-stone">no free-ship threshold set</span>
                  ) : o.freeShipMet ? (
                    <span className="ml-2 rounded-full bg-moss/15 px-2 py-0.5 text-xs font-medium text-moss-600">free shipping ✓</span>
                  ) : (
                    <span className="ml-2 rounded-full bg-ochre/20 px-2 py-0.5 text-xs text-ink">add {formatPrice(o.gapCents)} for free shipping</span>
                  )}
                </span>
              </div>
              <table className="mt-3 w-full text-sm">
                <tbody>
                  {o.items.map((it) => (
                    <tr key={it.offeringId} className={`border-t border-sand/60 ${it.exact ? "" : "bg-ochre/5"}`}>
                      <td className="py-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link href={`/admin/products/${it.productId}/edit`} className="text-forest hover:text-moss">{it.productName}</Link>
                          {it.exact ? (
                            <span className="rounded-full bg-moss/15 px-2 py-0.5 text-xs font-medium text-moss-600">exact ✓</span>
                          ) : (
                            <span className="rounded-full bg-ochre/25 px-2 py-0.5 text-xs font-medium text-ink" title="Same-species proxy: confirm the exact variety at this vendor before ordering">proxy</span>
                          )}
                          {!it.inStock && (
                            <span className="rounded-full bg-clay/15 px-2 py-0.5 text-xs font-medium text-clay" title="Out of stock at the vendor; most seed houses take the order and ship when it is back for the season">vendor out of stock</span>
                          )}
                          <span className="text-xs text-stone">{it.stock === 0 ? "out" : `${it.stock} left`} · {it.demand} sold{it.waitlist > 0 ? ` · ${it.waitlist} waiting` : ""}</span>
                        </div>
                        {!it.exact && <p className="text-xs text-stone">vendor sells: {it.offeringVariety} — confirm the exact variety before ordering</p>}
                      </td>
                      <td className="py-1.5 text-right text-stone">
                        {it.packsToBuy > 1 ? `${it.packsToBuy} × ` : ""}{it.packLabel ?? `${it.seedCount ?? "?"} seeds`}
                        <span className="block text-[11px] text-stone/70">refill ~{it.targetPackets} packets</span>
                      </td>
                      <td className="py-1.5 pl-4 text-right">
                        {formatPrice(it.priceCents)}
                        {it.packsToBuy > 1 && <span className="block text-[11px] text-stone/70">{formatPrice(it.packPriceCents)} ea</span>}
                      </td>
                      <td className="py-1.5 pl-4 text-right text-stone">{it.costPer1000Cents != null ? `${formatPrice(it.costPer1000Cents)}/k` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

          {plan.unsourced.length > 0 && (
            <div className="rounded-lg border border-ochre/40 bg-ochre/10 p-4">
              <p className="text-sm font-medium text-ink">{plan.unsourced.length} variet{plan.unsourced.length === 1 ? "y needs" : "ies need"} a bulk source</p>
              <p className="mt-1 text-xs text-stone">Low on stock with demand, but no exact bulk untreated match. Each shows the closest same-species bulk option; click Link to source it from that offering (a different cultivar, so your call).</p>
              <UnsourcedSuggestions items={plan.unsourced.slice(0, 30)} />
            </div>
          )}

          {plan.deferred.length > 0 && <DeferredSection items={plan.deferred} />}
        </div>
      )}
    </section>
  );
}

function DeferredSection({ items }: { items: DeferredItem[] }) {
  const f1 = items.filter((i) => i.reason === "f1");
  const bulk = items.filter((i) => i.reason === "bulk");
  return (
    <div className="rounded-lg border border-sand bg-white p-4">
      <p className="text-sm font-medium text-ink">Not auto-ordered ({items.length})</p>
      <p className="mt-1 text-xs text-stone">
        Low with demand, but left out of the order total on purpose. Buy any of these manually if you want them.
      </p>
      {f1.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium uppercase tracking-wide text-stone">F1 / hybrid · {f1.length} (seed is expensive; order manually if wanted)</p>
          <ul className="mt-1.5 space-y-1 text-sm">
            {f1.slice(0, 20).map((i) => (
              <li key={i.productId} className="flex flex-wrap items-baseline gap-x-2 text-ink">
                <span className="font-medium">{i.productName}</span>
                <span className="text-xs text-stone">
                  {i.stock === 0 ? "out" : `${i.stock} left`} · {i.demand} sold
                  {i.vendorName ? ` · ${i.vendorName}` : ""}{i.priceCents != null ? ` ${formatPrice(i.priceCents)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {bulk.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium uppercase tracking-wide text-stone">No right-sized source · {bulk.length} (only tiny packets or institutional bulk)</p>
          <ul className="mt-1.5 space-y-1 text-sm">
            {bulk.slice(0, 20).map((i) => (
              <li key={i.productId} className="flex flex-wrap items-baseline gap-x-2 text-ink">
                <span className="font-medium">{i.productName}</span>
                <span className="text-xs text-stone">
                  {i.demand} sold · closest is {i.seedCount?.toLocaleString() ?? "?"} seeds
                  {i.priceCents != null ? ` for ${formatPrice(i.priceCents)}` : ""}{i.vendorName ? ` (${i.vendorName})` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-sand bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-stone">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-forest">{value}</p>
    </div>
  );
}
