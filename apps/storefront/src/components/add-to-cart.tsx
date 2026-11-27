"use client";

import { useState } from "react";

/** Placeholder until the cart lands in Phase 1. Gives real click feedback. */
export function AddToCart({ inStock }: { inStock: boolean }) {
  const [added, setAdded] = useState(false);

  if (!inStock) {
    return (
      <button
        disabled
        className="w-full cursor-not-allowed rounded-full bg-sand px-6 py-3.5 font-medium text-stone"
      >
        Sold out — notify me
      </button>
    );
  }

  return (
    <button
      onClick={() => {
        setAdded(true);
        setTimeout(() => setAdded(false), 1500);
      }}
      className="w-full rounded-full bg-moss px-6 py-3.5 font-medium text-cream transition hover:bg-moss-600"
    >
      {added ? "Added ✓" : "Add to cart"}
    </button>
  );
}
