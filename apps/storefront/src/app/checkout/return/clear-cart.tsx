"use client";

import { useEffect } from "react";
import { useCart } from "@/lib/cart/cart-context";

/** Empties the cart once the order is confirmed.
 *  Guard on `ready` so we clear AFTER localStorage hydration — otherwise the
 *  provider's hydration effect (which runs after this child effect) re-populates
 *  the cart right after we clear it. */
export function ClearCart() {
  const { clear, ready } = useCart();
  useEffect(() => {
    if (ready) clear();
  }, [ready, clear]);
  return null;
}
