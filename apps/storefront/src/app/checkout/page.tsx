"use client";

import { useCallback } from "react";
import Link from "next/link";
import { loadStripe } from "@stripe/stripe-js";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { useCart } from "@/lib/cart/cart-context";

const pk = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = pk ? loadStripe(pk) : null;

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <h1 className="font-display text-3xl font-semibold text-forest">Checkout</h1>
      <p className="mt-4 text-stone">{children}</p>
      <Link href="/shop" className="mt-8 inline-block text-moss hover:underline">
        ← Back to shop
      </Link>
    </div>
  );
}

export default function CheckoutPage() {
  const { items, ready, count, shipToZip } = useCart();

  const fetchClientSecret = useCallback(async () => {
    const res = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: items.map((i) => ({ productId: i.productId, qty: i.qty })),
        toZip: shipToZip,
      }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || "Could not start checkout.");
    }
    const { clientSecret } = await res.json();
    return clientSecret as string;
  }, [items, shipToZip]);

  if (!stripePromise) {
    return <Notice>Checkout isn’t configured yet — Stripe keys are still being set up.</Notice>;
  }
  if (!ready) return <Notice>Loading your cart…</Notice>;
  if (count === 0) return <Notice>Your cart is empty.</Notice>;

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <EmbeddedCheckoutProvider stripe={stripePromise} options={{ fetchClientSecret }}>
        <EmbeddedCheckout />
      </EmbeddedCheckoutProvider>
    </div>
  );
}
