import { db, desc, schema } from "@wayland/db";
import { formatPrice } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AbandonedCartsPage() {
  const carts = await db.query.abandonedCarts.findMany({
    orderBy: desc(schema.abandonedCarts.createdAt),
    limit: 100,
  });

  const recovered = carts.filter((c) => c.recoveredAt).length;
  const openValue = carts.filter((c) => !c.recoveredAt).reduce((s, c) => s + c.amountTotalCents, 0);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-forest">Abandoned carts</h1>
          <p className="mt-1 text-sm text-stone">
            {carts.length} captured · {recovered} recovered · {formatPrice(openValue)} still open
          </p>
        </div>
      </div>

      <div className="mt-6">
        {carts.length === 0 ? (
          <p className="rounded-xl border border-sand bg-white p-8 text-center text-sm text-stone">
            No abandoned carts yet. When a checkout expires with an email entered, it&apos;ll appear here
            and the shopper gets a branded recovery email automatically.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-sand bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-sand text-left text-xs uppercase tracking-wide text-stone">
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="px-2 py-2.5">Cart</th>
                  <th className="px-2 py-2.5 text-right">Value</th>
                  <th className="px-2 py-2.5">When</th>
                  <th className="px-4 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {carts.map((c) => (
                  <tr key={c.id} className="border-b border-sand/60 last:border-0 hover:bg-cream/50">
                    <td className="px-4 py-2.5">
                      <span className="text-ink">{c.email}</span>
                    </td>
                    <td className="max-w-xs px-2 py-2.5">
                      <span className="block truncate text-stone">{c.itemsSummary ?? "—"}</span>
                    </td>
                    <td className="px-2 py-2.5 text-right font-medium">{formatPrice(c.amountTotalCents)}</td>
                    <td className="px-2 py-2.5 text-stone">
                      {c.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {c.recoveredAt ? (
                        <span className="rounded-full bg-moss/15 px-3 py-1 text-xs font-medium text-moss-600">
                          Recovered
                        </span>
                      ) : c.recoveryUrl ? (
                        <a
                          href={c.recoveryUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-full border border-sand px-3 py-1 text-xs font-medium text-stone hover:border-moss hover:text-moss"
                        >
                          {c.emailedAt ? "Emailed · open" : "Open"} ↗
                        </a>
                      ) : (
                        <span className="text-xs text-stone">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
