"use client";

import { useState } from "react";
import { useCart } from "@/lib/cart/cart-context";

export type ReorderItem = { productId: string; slug: string; name: string; imageUrl: string | null; priceCents: number };

export function ReorderButton({ items }: { items: ReorderItem[] }) {
  const cart = useCart();
  const [done, setDone] = useState(false);
  if (items.length === 0) return <span className="text-xs text-stone">No longer available</span>;
  return (
    <button
      onClick={() => { items.forEach((i) => cart.add(i)); setDone(true); }}
      className="rounded-full border border-forest px-4 py-1.5 text-sm font-medium text-forest transition hover:bg-forest hover:text-cream"
    >
      {done ? `Added ${items.length} to cart` : "Reorder"}
    </button>
  );
}
