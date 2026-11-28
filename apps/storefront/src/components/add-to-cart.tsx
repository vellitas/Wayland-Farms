"use client";

import { useState } from "react";
import { useCart } from "@/lib/cart/cart-context";

type Props = {
  product: {
    productId: string;
    slug: string;
    name: string;
    imageUrl: string | null;
    priceCents: number;
    inStock: boolean;
  };
};

export function AddToCart({ product }: Props) {
  const { add } = useCart();
  const [added, setAdded] = useState(false);

  if (!product.inStock) {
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
        add({
          productId: product.productId,
          slug: product.slug,
          name: product.name,
          imageUrl: product.imageUrl,
          priceCents: product.priceCents,
        });
        setAdded(true);
        setTimeout(() => setAdded(false), 1500);
      }}
      className="w-full rounded-full bg-moss px-6 py-3.5 font-medium text-cream transition hover:bg-moss-600"
    >
      {added ? "Added ✓" : "Add to cart"}
    </button>
  );
}
