"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useCart } from "@/lib/cart/cart-context";
import { formatPrice } from "@/lib/format";

type Rate = { label: string; amountCents: number };

export default function CartPage() {
  const { items, setQty, remove, subtotalCents, count, ready, shipToZip, setShipToZip } = useCart();
  const [rates, setRates] = useState<Rate[]>([]);
  const [loadingRates, setLoadingRates] = useState(false);
  const zipValid = /^\d{5}$/.test(shipToZip);

  // Fetch real shipping rates when we have a valid ZIP + items.
  useEffect(() => {
    if (!zipValid || items.length === 0) {
      setRates([]);
      return;
    }
    let cancelled = false;
    setLoadingRates(true);
    fetch("/api/shipping-rates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toZip: shipToZip, items: items.map((i) => ({ productId: i.productId, qty: i.qty })) }),
    })
      .then((r) => r.json())
      .then((d) => !cancelled && setRates(d.rates ?? []))
      .catch(() => !cancelled && setRates([]))
      .finally(() => !cancelled && setLoadingRates(false));
    return () => {
      cancelled = true;
    };
  }, [shipToZip, zipValid, items]);

  if (ready && count === 0) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-24 text-center">
        <h1 className="font-display text-4xl font-semibold text-forest">Your cart is empty</h1>
        <p className="mt-3 text-stone">Find something worth growing.</p>
        <Link
          href="/shop"
          className="mt-8 inline-block rounded-full bg-moss px-7 py-3.5 font-medium text-cream transition hover:bg-moss-600"
        >
          Browse all seeds
        </Link>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm">
          <Link href="/shop/chile" className="text-moss hover:underline">Rare chiles</Link>
          <span className="h-4 w-px bg-sand" />
          <Link href="/collections/year-of-the-hot-pepper" className="text-moss hover:underline">Year of the Hot Pepper</Link>
          <span className="h-4 w-px bg-sand" />
          <Link href="/journal" className="text-moss hover:underline">Growing guides</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-12">
      <h1 className="font-display text-4xl font-semibold text-forest">Cart</h1>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_320px]">
        <ul className="divide-y divide-sand border-y border-sand">
          {items.map((item) => (
            <li key={item.productId} className="flex gap-4 py-5">
              <Link
                href={`/product/${item.slug}`}
                className="relative h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-parchment"
              >
                {item.imageUrl && (
                  <Image src={item.imageUrl} alt={item.name} fill sizes="96px" className="object-cover" />
                )}
              </Link>

              <div className="flex flex-1 flex-col">
                <Link
                  href={`/product/${item.slug}`}
                  className="font-display text-lg text-forest hover:text-moss"
                >
                  {item.name}
                </Link>
                <p className="text-sm text-stone">{formatPrice(item.priceCents)} each</p>

                <div className="mt-auto flex items-center gap-3">
                  <div className="flex items-center rounded-full border border-sand">
                    <button
                      onClick={() => setQty(item.productId, item.qty - 1)}
                      className="px-3 py-1 text-lg text-stone hover:text-forest"
                      aria-label="Decrease quantity"
                    >
                      −
                    </button>
                    <span className="w-8 text-center text-sm">{item.qty}</span>
                    <button
                      onClick={() => setQty(item.productId, item.qty + 1)}
                      className="px-3 py-1 text-lg text-stone hover:text-forest"
                      aria-label="Increase quantity"
                    >
                      +
                    </button>
                  </div>
                  <button
                    onClick={() => remove(item.productId)}
                    className="text-sm text-clay hover:underline"
                  >
                    Remove
                  </button>
                </div>
              </div>

              <p className="font-semibold text-ink">{formatPrice(item.priceCents * item.qty)}</p>
            </li>
          ))}
        </ul>

        <aside className="h-fit rounded-card border border-sand bg-white p-6">
          <div className="flex justify-between text-sm">
            <span className="text-stone">Subtotal</span>
            <span className="font-semibold text-ink">{formatPrice(subtotalCents)}</span>
          </div>

          {/* Shipping estimate (optional, not a gate; Stripe prices the real address) */}
          <div className="mt-5 border-t border-sand pt-4">
            <label className="text-xs font-medium uppercase tracking-wide text-stone">Estimate shipping (optional)</label>
            <input
              inputMode="numeric"
              value={shipToZip}
              onChange={(e) => setShipToZip(e.target.value)}
              placeholder="e.g. 05301"
              className="mt-1.5 w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss"
            />
            {zipValid && (
              <div className="mt-3 space-y-1.5 text-sm">
                {loadingRates && <p className="text-stone">Getting rates…</p>}
                {!loadingRates &&
                  rates.map((r) => (
                    <div key={r.label} className="flex justify-between">
                      <span className="text-ink/80">{r.label}</span>
                      <span className="font-medium text-ink">{formatPrice(r.amountCents)}</span>
                    </div>
                  ))}
                {!loadingRates && rates.length === 0 && (
                  <p className="text-stone">No rates found, check the ZIP.</p>
                )}
                <p className="pt-1 text-xs text-stone">Choose your method at checkout.</p>
              </div>
            )}
          </div>

          <Link
            href="/checkout"
            className="mt-5 block rounded-full bg-moss px-6 py-3.5 text-center font-medium text-cream transition hover:bg-moss-600"
          >
            Checkout
          </Link>
          <p className="mt-2 text-center text-xs text-stone">Have a discount code? Add it at checkout.</p>
          <Link href="/shop" className="mt-3 block text-center text-sm text-moss hover:underline">
            Continue shopping
          </Link>

          <ul className="mt-5 space-y-1.5 border-t border-sand pt-4 text-xs text-stone">
            {["Secure checkout, powered by Stripe", "Shipped fresh from our family farm in Florida", "Untreated, non-GMO seed"].map((t) => (
              <li key={t} className="flex items-center gap-1.5"><span className="text-sage" aria-hidden>✓</span> {t}</li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
