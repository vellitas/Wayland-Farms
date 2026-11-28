"use client";

import { useEffect } from "react";
import { useCart } from "@/lib/cart/cart-context";

/** Empties the cart once the order is confirmed. */
export function ClearCart() {
  const { clear } = useCart();
  useEffect(() => {
    clear();
  }, [clear]);
  return null;
}
