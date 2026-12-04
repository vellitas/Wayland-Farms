"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

/** A variety the shopper saved to grow. Minimal, display-only; details are fetched
 *  by productId on the Grow List page. Mirrors the cart's localStorage approach so
 *  it works without a customer account. */
export type GrowItem = {
  productId: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  priceCents: number;
  daysToMaturity: number | null;
};

type GrowState = {
  items: GrowItem[];
  has: (productId: string) => boolean;
  toggle: (item: GrowItem) => void;
  remove: (productId: string) => void;
  clear: () => void;
  count: number;
  ready: boolean;
};

const Ctx = createContext<GrowState | null>(null);
const STORAGE_KEY = "wf_growlist_v1";

export function GrowListProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<GrowItem[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try { const raw = localStorage.getItem(STORAGE_KEY); if (raw) setItems(JSON.parse(raw)); } catch { /* ignore */ }
    setReady(true);
  }, []);
  useEffect(() => { if (ready) localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); }, [items, ready]);

  const toggle = useCallback((item: GrowItem) => {
    setItems((prev) => prev.some((p) => p.productId === item.productId) ? prev.filter((p) => p.productId !== item.productId) : [...prev, item]);
  }, []);
  const remove = useCallback((productId: string) => setItems((prev) => prev.filter((p) => p.productId !== productId)), []);
  const clear = useCallback(() => setItems([]), []);

  const value = useMemo<GrowState>(() => ({
    items, has: (id) => items.some((p) => p.productId === id), toggle, remove, clear, count: items.length, ready,
  }), [items, toggle, remove, clear, ready]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useGrowList(): GrowState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useGrowList must be used within <GrowListProvider>");
  return ctx;
}
