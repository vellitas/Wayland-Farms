"use client";

import Image from "next/image";
import Link from "next/link";
import { useCompare } from "@/lib/compare/compare-context";
import { useCart } from "@/lib/cart/cart-context";
import { formatPrice } from "@/lib/format";
import { HEAT_LEVELS, formatSHU } from "@/lib/types";

const heatLabel = (lvl: string) => HEAT_LEVELS.find((h) => h.key === lvl)?.label ?? "";

export default function ComparePage() {
  const { items, remove, clear, ready } = useCompare();
  const cart = useCart();

  if (!ready) return <div className="mx-auto max-w-6xl px-4 py-10 text-stone">Loading…</div>;

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-4xl" aria-hidden>⇄</p>
        <h1 className="mt-3 font-display text-3xl font-semibold text-forest">Nothing to compare yet</h1>
        <p className="mt-1 text-sm text-stone">Tick &quot;Compare&quot; on a few varieties (great for sizing up chile heat) and they&apos;ll line up here.</p>
        <Link href="/shop/chile" className="mt-5 inline-block rounded-full bg-forest px-5 py-2 text-sm font-medium text-cream hover:bg-moss">Browse chiles</Link>
      </div>
    );
  }

  const rows: { label: string; render: (i: (typeof items)[number]) => React.ReactNode }[] = [
    { label: "Price", render: (i) => formatPrice(i.priceCents) },
    { label: "Heat", render: (i) => (i.heat ? heatLabel(i.heat.level) : "—") },
    { label: "Scoville", render: (i) => (i.heat ? formatSHU(i.heat) : "—") },
    { label: "Days to maturity", render: (i) => (i.daysToMaturity != null ? `${i.daysToMaturity} days` : "—") },
    { label: "Organic", render: (i) => (i.organic ? "Yes" : "—") },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Side by side</p>
          <h1 className="mt-1 font-display text-4xl font-semibold text-forest">Compare varieties</h1>
        </div>
        <button onClick={clear} className="text-sm text-stone hover:text-clay">Clear all</button>
      </div>

      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr>
              <th className="w-32" />
              {items.map((i) => (
                <th key={i.productId} className="border-b border-sand p-3 text-left align-top">
                  <Link href={`/product/${i.slug}`} className="block">
                    <span className="relative block aspect-square w-full overflow-hidden rounded bg-parchment">
                      {i.imageUrl ? <Image src={i.imageUrl} alt={i.name} fill sizes="200px" className="object-cover" /> : <span className="flex h-full items-center justify-center text-2xl">🌱</span>}
                    </span>
                    <span className="mt-2 block font-display font-medium text-forest">{i.name}</span>
                  </Link>
                  <button onClick={() => remove(i.productId)} className="mt-1 text-xs text-stone hover:text-clay">Remove</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td className="border-b border-sand/60 p-3 text-xs font-medium uppercase tracking-wide text-stone">{r.label}</td>
                {items.map((i) => (
                  <td key={i.productId} className={`border-b border-sand/60 p-3 ${r.label === "Heat" ? "font-medium text-clay" : "text-ink"}`}>{r.render(i)}</td>
                ))}
              </tr>
            ))}
            <tr>
              <td className="p-3" />
              {items.map((i) => (
                <td key={i.productId} className="p-3">
                  <button onClick={() => cart.add({ productId: i.productId, slug: i.slug, name: i.name, imageUrl: i.imageUrl, priceCents: i.priceCents })} className="rounded-full bg-forest px-4 py-1.5 text-xs font-medium text-cream hover:bg-moss">Add to cart</button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
