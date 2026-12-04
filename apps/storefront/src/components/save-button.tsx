"use client";

import { useGrowList, type GrowItem } from "@/lib/grow-list/grow-list-context";

/** Heart toggle to save a variety to the Grow List. Two styles: an icon overlay for
 *  product cards, and a full button for the product page. */
export function SaveButton({ item, variant = "icon" }: { item: GrowItem; variant?: "icon" | "full" }) {
  const { has, toggle, ready } = useGrowList();
  const saved = ready && has(item.productId);
  const onClick = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); toggle(item); };

  if (variant === "full") {
    return (
      <button
        onClick={onClick}
        aria-pressed={saved}
        className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition ${saved ? "border-moss bg-moss/10 text-moss-600" : "border-forest text-forest hover:bg-parchment"}`}
      >
        <span aria-hidden>{saved ? "♥" : "♡"}</span>
        {saved ? "In your Grow List" : "Save to Grow List"}
      </button>
    );
  }

  return (
    <button
      onClick={onClick}
      aria-label={saved ? "Remove from Grow List" : "Save to Grow List"}
      aria-pressed={saved}
      className={`absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full border text-base shadow-sm transition ${saved ? "border-moss bg-moss text-cream" : "border-sand bg-white/90 text-forest hover:bg-white"}`}
    >
      <span aria-hidden>{saved ? "♥" : "♡"}</span>
    </button>
  );
}
