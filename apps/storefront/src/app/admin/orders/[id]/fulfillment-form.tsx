"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FULFILLMENT_STATUSES, PAYMENT_STATUSES } from "@/lib/order-status";
import { updateOrder } from "../../actions";

type Initial = {
  fulfillmentStatus: string;
  paymentStatus: string;
  trackingNumber: string;
  shippingMethod: string;
  staffNote: string;
};

export function FulfillmentForm({ orderId, initial }: { orderId: string; initial: Initial }) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);

  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || saved;

  const field = (k: keyof Initial) => ({
    value: form[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      setForm((f) => ({ ...f, [k]: e.target.value }));
      setSaved(false);
    },
  });

  const save = () =>
    startTransition(async () => {
      await updateOrder(orderId, form);
      setSaved(true);
      router.refresh();
    });

  const input = "w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss";
  const labelCls = "text-xs font-medium uppercase tracking-wide text-stone";

  return (
    <section className="h-fit rounded-xl border border-sand bg-white p-5">
      <h2 className="font-medium text-forest">Fulfillment</h2>

      <div className="mt-4 space-y-4">
        <label className="block">
          <span className={labelCls}>Fulfillment status</span>
          <select {...field("fulfillmentStatus")} className={`${input} mt-1`}>
            {FULFILLMENT_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className={labelCls}>Tracking number</span>
          <input {...field("trackingNumber")} placeholder="e.g. 9400 1000…" className={`${input} mt-1`} />
        </label>

        <label className="block">
          <span className={labelCls}>Shipping method</span>
          <input {...field("shippingMethod")} placeholder="USPS Ground Advantage" className={`${input} mt-1`} />
        </label>

        <label className="block">
          <span className={labelCls}>Payment status</span>
          <select {...field("paymentStatus")} className={`${input} mt-1`}>
            {PAYMENT_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className={labelCls}>Staff note</span>
          <textarea {...field("staffNote")} rows={3} className={`${input} mt-1 resize-y`} />
        </label>

        <button
          onClick={save}
          disabled={pending || (!dirty && !saved)}
          className="w-full rounded-full bg-moss px-6 py-2.5 font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
        >
          {pending ? "Saving…" : saved ? "Saved ✓" : "Save changes"}
        </button>
      </div>
    </section>
  );
}
