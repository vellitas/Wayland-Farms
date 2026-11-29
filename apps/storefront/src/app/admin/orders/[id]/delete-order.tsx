"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteOrder } from "../../actions";

export function DeleteOrder({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const onDelete = () => {
    if (!confirm("Permanently delete this order? This cannot be undone.")) return;
    start(async () => {
      await deleteOrder(orderId);
      router.push("/admin/orders");
      router.refresh();
    });
  };

  return (
    <div className="rounded-xl border border-clay/40 bg-clay/5 p-5">
      <h3 className="font-medium text-clay">Danger zone</h3>
      <p className="mt-1 max-w-prose text-sm text-stone">
        Permanently delete this order and its line items. This cannot be undone. Use it for test or
        cancelled orders you have already refunded in Stripe.
      </p>
      <button
        onClick={onDelete}
        disabled={pending}
        className="mt-4 rounded-full border border-clay px-5 py-2 text-sm font-medium text-clay transition hover:bg-clay hover:text-cream disabled:opacity-50"
      >
        {pending ? "Deleting…" : "Delete order"}
      </button>
    </div>
  );
}
