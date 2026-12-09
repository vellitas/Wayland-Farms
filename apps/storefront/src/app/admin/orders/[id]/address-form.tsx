"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateShippingAddress } from "../../actions";

export type EditableAddress = {
  name?: string; company?: string; street1?: string; street2?: string;
  city?: string; state?: string; postalCode?: string; country?: string; phone?: string;
};

export function AddressForm({ orderId, email, initial, labelBought }: { orderId: string; email: string; initial: EditableAddress; labelBought: boolean }) {
  const [editing, setEditing] = useState(false);
  const [a, setA] = useState<EditableAddress>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const set = (k: keyof EditableAddress) => (e: React.ChangeEvent<HTMLInputElement>) => setA((p) => ({ ...p, [k]: e.target.value }));

  const save = () => {
    setError(null);
    start(async () => {
      const r = await updateShippingAddress(orderId, a);
      if (r && !r.ok) { setError(r.error); return; }
      setEditing(false);
      router.refresh();
    });
  };

  if (!editing) {
    return (
      <section className="rounded-xl border border-sand bg-white p-5 text-sm">
        <div className="flex items-center justify-between">
          <h2 className="font-medium text-forest">Customer</h2>
          <button onClick={() => { setA(initial); setEditing(true); }} className="text-xs font-medium text-moss-600 hover:text-forest">Edit address</button>
        </div>
        <p className="mt-2 text-ink">{email}</p>
        {a.name && <p className="mt-3 font-medium text-ink">{a.name}</p>}
        <p className="text-stone">
          {[a.street1, a.street2].filter(Boolean).join(", ")}
          <br />
          {[a.city, a.state, a.postalCode].filter(Boolean).join(", ")}
          {a.country ? `, ${a.country}` : ""}
        </p>
      </section>
    );
  }

  const Field = ({ k, label, ph }: { k: keyof EditableAddress; label: string; ph?: string }) => (
    <label className="block text-xs">
      <span className="text-stone">{label}</span>
      <input value={a[k] ?? ""} onChange={set(k)} placeholder={ph} className="mt-0.5 w-full rounded-lg border border-sand px-2 py-1.5 text-sm text-ink" />
    </label>
  );

  return (
    <section className="rounded-xl border border-moss/40 bg-moss/5 p-5 text-sm">
      <h2 className="font-medium text-forest">Edit shipping address</h2>
      {labelBought && (
        <p className="mt-2 rounded-lg bg-ochre/20 px-3 py-2 text-xs text-ink">
          A shipping label was already purchased. Changing the address here updates the record but does <strong>not</strong> reprint the label; refund/void it and buy a new one for the corrected address.
        </p>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="col-span-2"><Field k="name" label="Name" /></div>
        <div className="col-span-2"><Field k="street1" label="Street" ph="123 Main St" /></div>
        <div className="col-span-2"><Field k="street2" label="Apt / Unit" ph="Unit 2401" /></div>
        <Field k="city" label="City" />
        <Field k="state" label="State" ph="AZ" />
        <Field k="postalCode" label="ZIP" ph="85288" />
        <Field k="country" label="Country" ph="US" />
        <div className="col-span-2"><Field k="phone" label="Phone (optional)" /></div>
      </div>
      {error && <p className="mt-2 text-sm text-clay">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button onClick={save} disabled={pending} className="rounded-full bg-forest px-4 py-1.5 text-sm font-medium text-cream hover:bg-forest/90 disabled:opacity-50">{pending ? "Saving…" : "Save address"}</button>
        <button onClick={() => { setEditing(false); setError(null); }} className="rounded-full border border-sand px-4 py-1.5 text-sm hover:border-forest">Cancel</button>
      </div>
    </section>
  );
}
