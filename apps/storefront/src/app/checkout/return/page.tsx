import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getStripe, stripeConfigured } from "@/lib/stripe";
import { getFeaturedProducts } from "@/lib/catalog";
import { getPublishedPosts } from "@/lib/journal";
import { ProductCard } from "@/components/product-card";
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
  const [featured, allPosts] = await Promise.all([getFeaturedProducts(4), getPublishedPosts()]);
  const guides = allPosts.slice(0, 3);

  return (
    <div className="px-4 py-20">
      <div className="mx-auto max-w-xl text-center">
        <ClearCart />
        <p className="text-5xl">🌱</p>
        <h1 className="mt-4 font-display text-4xl font-semibold text-forest">Thank you!</h1>
        <p className="mt-3 text-stone">
          Your order is confirmed{email ? <>, a receipt is on its way to <strong>{email}</strong></> : null}.
        </p>
        <p className="mt-2 text-lg font-semibold text-ink">{formatPrice(total)}</p>
        <Link
          href="/shop"
          className="mt-10 inline-block rounded-full bg-moss px-7 py-3.5 font-medium text-cream transition hover:bg-moss-600"
        >
          Keep shopping
        </Link>
      </div>

      {featured.length > 0 && (
        <section className="mx-auto mt-20 max-w-6xl">
          <h2 className="font-display text-2xl font-semibold text-forest">More to grow</h2>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {featured.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        </section>
      )}

      {guides.length > 0 && (
        <section className="mx-auto mt-16 max-w-2xl text-center">
          <p className="eyebrow">While your seeds are on the way</p>
          <h2 className="mt-2 font-display text-2xl font-semibold text-forest">Get a head start from the Journal</h2>
          <ul className="mt-5 space-y-2">
            {guides.map((g) => (
              <li key={g.slug}><Link href={`/journal/${g.slug}`} className="text-moss hover:underline">{g.title}</Link></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
