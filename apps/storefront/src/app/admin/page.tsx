import Link from "next/link";
import { getDashboard, getActionQueue } from "@/lib/admin";
import { formatPrice } from "@/lib/format";
import { fulfillmentLabel } from "@/lib/order-status";
import { orderDisplay } from "@/lib/order-number";

export const dynamic = "force-dynamic";

const CATEGORY_STYLE: Record<string, string> = {
  Fulfillment: "bg-clay/10 text-clay",
  Restock: "bg-ochre/15 text-ink",
  Catalog: "bg-moss/15 text-moss-600",
  "Low stock": "bg-ochre/15 text-ink",
  Marketing: "bg-sage/15 text-forest",
  Finance: "bg-forest/10 text-forest",
};

export default async function AdminDashboard() {
  const [d, actions] = await Promise.all([getDashboard(), getActionQueue()]);
  const maxRev = Math.max(...d.spark.map((s) => s.rev), 1);

  return (
    <div className="space-y-8">
      <h1 className="font-display text-3xl font-semibold text-forest">Dashboard</h1>

      {/* This week: the business-manager action queue */}
      <section className="rounded-xl border border-moss/30 bg-parchment p-5">
        <h2 className="font-medium text-forest">This week</h2>
        {actions.length === 0 ? (
          <p className="mt-2 text-sm text-stone">Nothing needs your attention. The store is running clean. 🌱</p>
        ) : (
          <ul className="mt-3 divide-y divide-sand">
            {actions.map((act, i) => (
              <li key={i}>
                <Link href={act.href} className="flex items-start gap-3 py-3 hover:text-moss">
                  <span className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${CATEGORY_STYLE[act.category] ?? "bg-sand text-stone"}`}>
                    {act.category}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium text-forest">{act.title}</span>
                    <span className="block text-sm text-stone">{act.detail}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Revenue KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Today" value={formatPrice(d.kpis.revToday)} sub={`${d.kpis.nToday} order${d.kpis.nToday === 1 ? "" : "s"}`} />
        <Kpi label="Last 7 days" value={formatPrice(d.kpis.rev7)} sub={`${d.kpis.n7} orders`} />
        <Kpi label="Last 30 days" value={formatPrice(d.kpis.rev30)} sub={`${d.kpis.n30} orders`} />
        <Kpi label="Lifetime orders" value={d.kpis.nAll.toLocaleString()} sub={`${formatPrice(d.kpis.revAll)} all-time`} />
      </div>

      {/* 14-day revenue chart */}
      <section className="rounded-xl border border-sand bg-white p-5">
        <h2 className="text-sm font-medium text-forest">Revenue · last 14 days</h2>
        <div className="mt-4 flex h-28 items-end gap-1.5">
          {d.spark.map((s) => (
            <div key={s.label} className="flex flex-1 flex-col items-center gap-1" title={`${s.label}: ${formatPrice(s.rev)}`}>
              <div
                className="w-full rounded-t bg-moss/70"
                style={{ height: `${Math.max(2, Math.round((s.rev / maxRev) * 92))}%` }}
              />
              <span className="text-[9px] leading-none text-stone">{s.label.split(" ")[1]}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Action cards */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* Needs fulfillment */}
        <section className="rounded-xl border border-sand bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-medium text-forest">Needs fulfillment</h2>
            <Link href="/admin/orders?status=open" className="text-sm text-moss hover:underline">
              View all{d.needsFulfillment.count > 0 ? ` (${d.needsFulfillment.count})` : ""} →
            </Link>
          </div>
          {d.needsFulfillment.orders.length === 0 ? (
            <p className="mt-4 text-sm text-stone">All caught up, nothing waiting to ship. 🌱</p>
          ) : (
            <ul className="mt-3 divide-y divide-sand">
              {d.needsFulfillment.orders.map((o) => (
                <li key={o.id}>
                  <Link href={`/admin/orders/${o.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-moss">
                    <div className="min-w-0">
                      <span className="font-medium text-forest">{orderDisplay(o)}</span>{" "}
                      <span className="truncate text-stone">{o.email}</span>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-medium">{formatPrice(o.totalCents)}</div>
                      <div className="text-xs text-stone">{fulfillmentLabel(o.fulfillmentStatus)}</div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Low stock */}
        <section className="rounded-xl border border-sand bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-medium text-forest">Low &amp; out of stock</h2>
            <span className="text-sm text-stone">
              {d.stock.oos} out · {d.stock.low} low
            </span>
          </div>
          {d.stock.items.length === 0 ? (
            <p className="mt-4 text-sm text-stone">Every enabled product is well stocked.</p>
          ) : (
            <ul className="mt-3 divide-y divide-sand">
              {d.stock.items.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <Link href={`/admin/products/${p.id}/edit`} className="min-w-0 truncate text-forest hover:text-moss">
                    {p.name}
                  </Link>
                  <span className="flex shrink-0 items-center gap-2">
                    {p.waiting > 0 && (
                      <span className="rounded-full bg-moss/15 px-2 py-0.5 text-xs font-medium text-moss-600">
                        {p.waiting} waiting
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        p.stock === 0 ? "bg-clay/10 text-clay" : "bg-ochre/15 text-ink"
                      }`}
                    >
                      {p.stock === 0 ? "Out" : `${p.stock} left`}
                    </span>
                    {p.supplierUrl && (
                      <a
                        href={p.supplierUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-moss px-2.5 py-0.5 text-xs font-medium text-moss-600 transition hover:bg-moss hover:text-cream"
                      >
                        Reorder ↗
                      </a>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Top sellers */}
      <section className="rounded-xl border border-sand bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-medium text-forest">Top sellers · last 30 days</h2>
          <Link href="/admin/products" className="text-sm text-moss hover:underline">All products →</Link>
        </div>
        {d.topSellers.length === 0 ? (
          <p className="mt-4 text-sm text-stone">No sales in the last 30 days yet.</p>
        ) : (
          <ol className="mt-3 divide-y divide-sand">
            {d.topSellers.map((p, i) => (
              <li key={p.id}>
                <Link href={`/admin/products/${p.id}/edit`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-moss">
                  <span className="min-w-0 truncate">
                    <span className="mr-2 text-stone">{i + 1}.</span>
                    <span className="font-medium text-forest">{p.name}</span>
                  </span>
                  <span className="shrink-0 text-right text-stone">
                    <span className="font-medium text-ink">{p.units}</span> sold · {formatPrice(p.revCents)}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-sand bg-white p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-stone">{label}</p>
      <p className="mt-1 font-display text-3xl font-semibold text-forest">{value}</p>
      <p className="mt-1 text-sm text-stone">{sub}</p>
    </div>
  );
}
