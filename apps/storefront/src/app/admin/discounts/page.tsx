import Link from "next/link";
import { stripeConfigured } from "@/lib/stripe";
import { listDiscounts } from "@/lib/discounts";
import { DiscountsTable } from "./discounts-table";

export const dynamic = "force-dynamic";

export default async function DiscountsPage() {
  if (!stripeConfigured()) {
    return (
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Discounts</h1>
        <p className="mt-4 text-sm text-stone">Stripe isn&apos;t configured yet.</p>
      </div>
    );
  }

  const discounts = await listDiscounts();
  const active = discounts.filter((d) => d.active).length;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-forest">Discounts</h1>
          <p className="mt-1 text-sm text-stone">
            {discounts.length} code{discounts.length === 1 ? "" : "s"} · {active} active · customers
            enter them at checkout
          </p>
        </div>
        <Link
          href="/admin/discounts/new"
          className="rounded-full bg-moss px-5 py-2.5 text-sm font-medium text-cream transition hover:bg-moss-600"
        >
          + New code
        </Link>
      </div>

      <div className="mt-6">
        {discounts.length === 0 ? (
          <p className="rounded-xl border border-sand bg-white p-8 text-center text-sm text-stone">
            No discount codes yet. Create one to run a promotion.
          </p>
        ) : (
          <DiscountsTable discounts={discounts} />
        )}
      </div>
    </div>
  );
}
