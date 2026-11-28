import Link from "next/link";
import { DiscountForm } from "../discount-form";

export const dynamic = "force-dynamic";

export default function NewDiscountPage() {
  return (
    <div>
      <Link href="/admin/discounts" className="text-sm text-stone hover:text-moss">← Discounts</Link>
      <h1 className="mt-2 font-display text-3xl font-semibold text-forest">New discount code</h1>
      <p className="mt-1 text-sm text-stone">
        Creates a Stripe promotion code. It takes effect immediately and can be deactivated anytime.
      </p>
      <div className="mt-6">
        <DiscountForm />
      </div>
    </div>
  );
}
