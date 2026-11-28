"use client";

import Image from "next/image";
import Link from "next/link";
import { useCart } from "@/lib/cart/cart-context";
import { formatPrice } from "@/lib/format";

export default function CartPage() {
  const { items, setQty, remove, subtotalCents, count, ready } = useCart();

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
          <p className="mt-1 text-xs text-stone">Shipping &amp; tax calculated at checkout.</p>
          <Link
            href="/checkout"
            className="mt-5 block rounded-full bg-moss px-6 py-3.5 text-center font-medium text-cream transition hover:bg-moss-600"
          >
            Checkout
          </Link>
          <Link
            href="/shop"
            className="mt-3 block text-center text-sm text-moss hover:underline"
          >
            Continue shopping
          </Link>
        </aside>
      </div>
    </div>
  );
}
