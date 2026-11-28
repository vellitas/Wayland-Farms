"use client";

import { useState, useTransition } from "react";
import { useCart } from "@/lib/cart/cart-context";
import { requestStockNotification } from "@/app/product/actions";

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

function NotifyWhenInStock({ productId }: { productId: string }) {
  const [email, setEmail] = useState("");
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (done) {
    return (
      <div className="rounded-xl border border-moss/30 bg-moss/5 px-4 py-3 text-sm text-forest">
        We&apos;ll email you the moment it&apos;s back. 🌱
      </div>
    );
  }

  return (
    <div>
      <p className="mb-2 text-sm text-stone">Sold out for the season — get an email when it returns.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setErr(null);
          start(async () => {
            const res = await requestStockNotification(productId, email);
            if (res.ok) setDone(true);
            else setErr(res.error ?? "Please try again.");
          });
        }}
        className="flex gap-2"
      >
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@email.com"
          className="min-w-0 flex-1 rounded-full border border-sand bg-white px-4 py-3 text-sm outline-none focus:border-moss"
        />
        <button
          type="submit"
          disabled={pending}
          className="shrink-0 rounded-full bg-moss px-5 py-3 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
        >
          {pending ? "…" : "Notify me"}
        </button>
      </form>
      {err && <p className="mt-2 text-sm text-clay">{err}</p>}
    </div>
  );
}

export function AddToCart({ product }: Props) {
  const { add } = useCart();
  const [added, setAdded] = useState(false);

  if (!product.inStock) {
    return <NotifyWhenInStock productId={product.productId} />;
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
