import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { db, sql, schema } from "@wayland/db";
import { formatPrice, itemTitle } from "@/lib/format";
import { parseTracking } from "@/lib/tracking";
import { orderDisplay } from "@/lib/order-number";
import { AccountLogin } from "./account-login";
import { ReorderButton, type ReorderItem } from "./reorder-button";
import { signOut } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your account", robots: { index: false } };

export default async function AccountPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return <AccountLogin />;

  const orders = await db.query.orders.findMany({
    where: sql`lower(${schema.orders.email}) = ${user.email.toLowerCase()}`,
    with: { items: true },
    orderBy: (o, { desc }) => [desc(o.createdAt)],
    limit: 30,
  });

  // Current product info so "Reorder" uses live price / availability / links.
  const pids = [...new Set(orders.flatMap((o) => o.items.map((i) => i.productId)).filter((p): p is string => !!p))];
  const prodMap = new Map<string, { slug: string; enabled: boolean; price: number; image: string | null }>();
  if (pids.length) {
    const rows = (await db.execute(sql`
      select p.id, p.slug, p.enabled,
        coalesce(p.price_from_cents, (select min(price_cents) from variants v where v.product_id = p.id)) price,
        (select url from product_images pi where pi.product_id = p.id order by position limit 1) image
      from products p where p.id in (${sql.join(pids.map((p) => sql`${p}`), sql`, `)})`)) as unknown as
      { id: string; slug: string; enabled: boolean; price: number | null; image: string | null }[];
    for (const r of rows) prodMap.set(r.id, { slug: r.slug, enabled: r.enabled, price: r.price ?? 0, image: r.image });
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">Your account</p>
          <h1 className="mt-1 font-display text-4xl font-semibold text-forest">Order history</h1>
          <p className="mt-1 text-sm text-stone">{user.email}</p>
        </div>
        <form action={signOut}>
          <button className="rounded-full border border-sand px-4 py-1.5 text-sm text-stone hover:text-clay">Sign out</button>
        </form>
      </div>

      {orders.length === 0 ? (
        <div className="mt-10 rounded-card border border-sand bg-white p-10 text-center">
          <p className="font-medium text-ink">No orders yet for this email</p>
          <p className="mt-1 text-sm text-stone">If you checked out with a different email, sign in with that one to see those orders.</p>
          <Link href="/shop" className="mt-5 inline-block rounded-full bg-forest px-5 py-2 text-sm font-medium text-cream hover:bg-moss">Browse the shop</Link>
        </div>
      ) : (
        <div className="mt-8 space-y-5">
          {orders.map((o) => {
            const reorder: ReorderItem[] = o.items
              .map((it) => {
                const p = it.productId ? prodMap.get(it.productId) : undefined;
                return p && p.enabled ? { productId: it.productId!, slug: p.slug, name: itemTitle(it.name), imageUrl: p.image, priceCents: p.price } : null;
              })
              .filter((x): x is ReorderItem => !!x);
            return (
              <div key={o.id} className="rounded-xl border border-sand bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-forest">Order {orderDisplay(o)}</p>
                    <p className="text-xs text-stone">
                      {o.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })} · {formatPrice(o.totalCents)}
                      {o.fulfillmentStatus ? ` · ${o.fulfillmentStatus.replace(/_/g, " ")}` : ""}
                    </p>
                    {o.trackingNumber && (
                      <p className="mt-0.5 text-xs text-stone">
                        Tracking:{" "}
                        {parseTracking(o.trackingNumber).map((t, i) => (
                          <span key={t.number}>
                            {i > 0 ? ", " : ""}
                            <a href={t.url} target="_blank" rel="noopener noreferrer" className="font-medium text-moss hover:underline">{t.number}</a>
                          </span>
                        ))}
                        {o.shippingMethod ? ` · ${o.shippingMethod}` : ""}
                      </p>
                    )}
                  </div>
                  <ReorderButton items={reorder} />
                </div>
                <ul className="mt-3 divide-y divide-sand/70 text-sm">
                  {o.items.map((it) => {
                    const p = it.productId ? prodMap.get(it.productId) : undefined;
                    return (
                      <li key={it.id} className="flex justify-between gap-4 py-1.5">
                        <span className="text-ink">
                          {p ? <Link href={`/product/${p.slug}`} className="hover:text-moss">{itemTitle(it.name)}</Link> : itemTitle(it.name)}
                          <span className="text-stone"> × {it.quantity}</span>
                        </span>
                        <span className="text-stone">{formatPrice(it.unitPriceCents * it.quantity)}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
