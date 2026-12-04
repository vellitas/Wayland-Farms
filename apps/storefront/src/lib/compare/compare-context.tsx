"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { HeatInfo } from "@/lib/types";

export type CompareItem = {
  productId: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  priceCents: number;
  daysToMaturity: number | null;
  organic: boolean;
  heat: HeatInfo | null;
};

export const COMPARE_MAX = 4;

type CompareState = {
  items: CompareItem[];
  has: (id: string) => boolean;
  toggle: (item: CompareItem) => void;
  remove: (id: string) => void;
  clear: () => void;
  count: number;
  full: boolean;
  ready: boolean;
};

const Ctx = createContext<CompareState | null>(null);
const STORAGE_KEY = "wf_compare_v1";

export function CompareProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CompareItem[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try { const raw = localStorage.getItem(STORAGE_KEY); if (raw) setItems(JSON.parse(raw)); } catch { /* ignore */ }
    setReady(true);
  }, []);
  useEffect(() => { if (ready) localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); }, [items, ready]);

  const toggle = useCallback((item: CompareItem) => {
    setItems((prev) => {
      if (prev.some((p) => p.productId === item.productId)) return prev.filter((p) => p.productId !== item.productId);
      if (prev.length >= COMPARE_MAX) return prev; // capped
      return [...prev, item];
    });
  }, []);
  const remove = useCallback((id: string) => setItems((prev) => prev.filter((p) => p.productId !== id)), []);
  const clear = useCallback(() => setItems([]), []);

  const value = useMemo<CompareState>(() => ({
    items, has: (id) => items.some((p) => p.productId === id), toggle, remove, clear,
    count: items.length, full: items.length >= COMPARE_MAX, ready,
  }), [items, toggle, remove, clear, ready]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCompare(): CompareState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useCompare must be used within <CompareProvider>");
  return ctx;
}
