"use client";

import Link from "next/link";
import { useCart } from "@/lib/cart/cart-context";

export function CartLink() {
  const { count, ready } = useCart();
  return (
    <Link
      href="/cart"
      className="relative shrink-0 rounded-full border border-forest px-4 py-2 text-sm font-medium text-forest transition hover:bg-forest hover:text-cream"
    >
      Cart
      {ready && count > 0 && (
        <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-clay px-1.5 text-xs font-semibold text-cream">
          {count}
        </span>
      )}
    </Link>
  );
}
