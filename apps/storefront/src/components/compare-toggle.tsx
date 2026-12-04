"use client";

import { useCompare, type CompareItem } from "@/lib/compare/compare-context";

/** Small "Compare" checkbox for product cards. */
export function CompareToggle({ item }: { item: CompareItem }) {
  const { has, toggle, full, ready } = useCompare();
  const on = ready && has(item.productId);
  const disabled = !on && full;
  return (
    <button
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (!disabled) toggle(item); }}
      aria-pressed={on}
      disabled={disabled}
      title={disabled ? `Compare up to ${4} at a time` : "Compare"}
      className={`inline-flex items-center gap-1 text-[11px] font-medium transition ${on ? "text-moss-600" : disabled ? "text-stone/40" : "text-stone hover:text-moss"}`}
    >
      <span aria-hidden>{on ? "☑" : "☐"}</span> Compare
    </button>
  );
}
