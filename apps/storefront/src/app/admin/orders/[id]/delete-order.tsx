"use client";

import { useTransition } from "react";
import { deleteOrder } from "../../actions";

export function DeleteOrder({ orderId }: { orderId: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      onClick={() => {
        if (confirm("Permanently delete this order? This cannot be undone.")) {
          start(() => deleteOrder(orderId));
        }
      }}
      disabled={pending}
      className="text-sm text-clay hover:underline disabled:opacity-50"
    >
      {pending ? "Deleting…" : "Delete this order"}
    </button>
  );
}
