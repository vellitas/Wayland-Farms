"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useGrowList, type GrowItem } from "@/lib/grow-list/grow-list-context";
import { useCart } from "@/lib/cart/cart-context";
import { formatPrice } from "@/lib/format";
import { getGrowPlanner, type GrowPlan } from "./actions";

export default function GrowListPage() {
  const { items, remove, clear, ready } = useGrowList();
  const cart = useCart();
  const [plans, setPlans] = useState<Record<string, GrowPlan>>({});

  const ids = useMemo(() => items.map((i) => i.productId), [items]);
  useEffect(() => {
    if (!ids.length) { setPlans({}); return; }
    let cancelled = false;
    getGrowPlanner(ids).then((rows) => { if (!cancelled) setPlans(Object.fromEntries(rows.map((r) => [r.productId, r]))); }).catch(() => {});
    return () => { cancelled = true; };
  }, [ids]);

  // Group saved varieties by crop for the planner.
  const groups = useMemo(() => {
    const m = new Map<string, GrowItem[]>();
    for (const it of items) { const crop = plans[it.productId]?.crop ?? "Other"; const arr = m.get(crop) ?? []; arr.push(it); m.set(crop, arr); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [items, plans]);

  const addAll = () => { for (const it of items) cart.add({ productId: it.productId, slug: it.slug, name: it.name, imageUrl: it.imageUrl, priceCents: it.priceCents }); };

  if (!ready) return <div className="mx-auto max-w-5xl px-4 py-10 text-stone">Loading…</div>;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div>
          <p className="eyebrow">Plan your garden</p>
          <h1 className="mt-1 font-display text-4xl font-semibold text-forest">Your Grow List</h1>
          <p className="mt-1 text-sm text-stone">{items.length} variet{items.length === 1 ? "y" : "ies"} saved. Add them to your cart when you&apos;re ready, or print your plan.</p>
        </div>
        {items.length > 0 && (
          <div className="flex gap-2">
            <button onClick={addAll} className="rounded-full bg-forest px-4 py-2 text-sm font-medium text-cream hover:bg-moss">Add all to cart</button>
            <button onClick={() => window.print()} className="rounded-full border border-forest px-4 py-2 text-sm font-medium text-forest hover:bg-parchment">Print</button>
            <button onClick={clear} className="rounded-full border border-sand px-4 py-2 text-sm text-stone hover:text-clay">Clear</button>
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div className="mt-10 rounded-card border border-sand bg-white p-10 text-center">
          <p className="text-4xl" aria-hidden>🌱</p>
          <p className="mt-3 font-medium text-ink">Your Grow List is empty</p>
          <p className="mt-1 text-sm text-stone">Tap the ♡ on any variety to save it here and plan your season.</p>
          <Link href="/shop" className="mt-5 inline-block rounded-full bg-forest px-5 py-2 text-sm font-medium text-cream hover:bg-moss">Browse the shop</Link>
        </div>
      ) : (
        <div className="mt-8 space-y-8">
          {groups.map(([crop, list]) => {
            const plan = list.map((i) => plans[i.productId]).find((p) => p?.startIndoors || p?.sun);
            return (
              <section key={crop}>
                <div className="flex items-baseline justify-between border-b border-sand pb-1.5">
                  <h2 className="font-display text-xl font-semibold text-forest">{crop}</h2>
                  <span className="text-xs text-stone">{list.length} variet{list.length === 1 ? "y" : "ies"}</span>
                </div>
                {plan && (plan.startIndoors || plan.sun) && (
                  <p className="mt-1.5 text-xs text-stone">
                    {plan.sun ? `${plan.sun}. ` : ""}{plan.startIndoors ? `Start: ${plan.startIndoors}.` : ""}
                  </p>
                )}
                <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                  {list.map((it) => (
                    <li key={it.productId} className="flex gap-3 rounded-card border border-sand bg-white p-3">
                      <Link href={`/product/${it.slug}`} className="relative h-16 w-16 shrink-0 overflow-hidden rounded bg-parchment">
                        {it.imageUrl ? <Image src={it.imageUrl} alt={it.name} fill sizes="64px" className="object-cover" /> : <span className="flex h-full items-center justify-center text-xl">🌱</span>}
                      </Link>
                      <div className="min-w-0 flex-1">
                        <Link href={`/product/${it.slug}`} className="font-medium text-forest hover:text-moss">{it.name}</Link>
                        <p className="text-xs text-stone">{it.daysToMaturity != null ? `${it.daysToMaturity} days · ` : ""}{formatPrice(it.priceCents)}</p>
                        <div className="mt-1.5 flex gap-3 text-xs print:hidden">
                          <button onClick={() => cart.add({ productId: it.productId, slug: it.slug, name: it.name, imageUrl: it.imageUrl, priceCents: it.priceCents })} className="font-medium text-moss hover:underline">Add to cart</button>
                          <button onClick={() => remove(it.productId)} className="text-stone hover:text-clay">Remove</button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
