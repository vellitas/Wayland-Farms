"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { CartItem } from "./types";

type CartState = {
  items: CartItem[];
  add: (item: Omit<CartItem, "qty">, qty?: number) => void;
  setQty: (productId: string, qty: number) => void;
  remove: (productId: string) => void;
  clear: () => void;
  count: number;
  subtotalCents: number;
  shipToZip: string;
  setShipToZip: (zip: string) => void;
  ready: boolean; // hydrated from localStorage yet?
};

const CartContext = createContext<CartState | null>(null);
const STORAGE_KEY = "wf_cart_v1";
const ZIP_KEY = "wf_ship_zip";

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [shipToZip, setShipToZipState] = useState("");
  const [ready, setReady] = useState(false);

  // Hydrate once on mount.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setItems(JSON.parse(raw));
      setShipToZipState(localStorage.getItem(ZIP_KEY) ?? "");
    } catch {
      /* ignore corrupt storage */
    }
    setReady(true);
  }, []);

  // Persist on change (after hydration, so we don't clobber with []).
  useEffect(() => {
    if (ready) localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }, [items, ready]);

  const setShipToZip = useCallback((zip: string) => {
    const clean = zip.replace(/\D/g, "").slice(0, 5);
    setShipToZipState(clean);
    try {
      localStorage.setItem(ZIP_KEY, clean);
    } catch {
      /* ignore */
    }
  }, []);

  const add = useCallback((item: Omit<CartItem, "qty">, qty = 1) => {
    setItems((prev) => {
      const i = prev.findIndex((p) => p.productId === item.productId);
      if (i >= 0) {
        const next = [...prev];
        next[i] = { ...next[i]!, qty: next[i]!.qty + qty };
        return next;
      }
      return [...prev, { ...item, qty }];
    });
  }, []);

  const setQty = useCallback((productId: string, qty: number) => {
    setItems((prev) =>
      qty <= 0
        ? prev.filter((p) => p.productId !== productId)
        : prev.map((p) => (p.productId === productId ? { ...p, qty } : p)),
    );
  }, []);

  const remove = useCallback(
    (productId: string) => setItems((prev) => prev.filter((p) => p.productId !== productId)),
    [],
  );

  const clear = useCallback(() => setItems([]), []);

  const value = useMemo<CartState>(() => {
    const count = items.reduce((n, i) => n + i.qty, 0);
    const subtotalCents = items.reduce((s, i) => s + i.priceCents * i.qty, 0);
    return { items, add, setQty, remove, clear, count, subtotalCents, shipToZip, setShipToZip, ready };
  }, [items, add, setQty, remove, clear, shipToZip, setShipToZip, ready]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartState {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within <CartProvider>");
  return ctx;
}
