import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getStripe, stripeConfigured } from "@/lib/stripe";
import { formatPrice } from "@/lib/format";
import { ClearCart } from "./clear-cart";

export const metadata: Metadata = { title: "Order confirmed" };
export const dynamic = "force-dynamic";

export default async function CheckoutReturnPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>;
}) {
  const { session_id } = await searchParams;
  if (!session_id || !stripeConfigured()) redirect("/cart");

  const session = await getStripe().checkout.sessions.retrieve(session_id);

  // Still paying → send them back to finish.
  if (session.status === "open") redirect("/checkout");

  const email = session.customer_details?.email;
  const total = session.amount_total ?? 0;

  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <ClearCart />
      <p className="text-5xl">🌱</p>
      <h1 className="mt-4 font-display text-4xl font-semibold text-forest">Thank you!</h1>
      <p className="mt-3 text-stone">
        Your order is confirmed{email ? <> — a receipt is on its way to <strong>{email}</strong></> : null}.
      </p>
      <p className="mt-2 text-lg font-semibold text-ink">{formatPrice(total)}</p>
      <Link
        href="/shop"
        className="mt-10 inline-block rounded-full bg-moss px-7 py-3.5 font-medium text-cream transition hover:bg-moss-600"
      >
        Keep shopping
      </Link>
    </div>
  );
}
