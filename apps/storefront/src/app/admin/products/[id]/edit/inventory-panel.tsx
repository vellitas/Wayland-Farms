"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { transferToAmazonFba } from "@/app/admin/actions";

/** Two-pool inventory: local (we ship, incl. Amazon FBM) and Amazon FBA (Amazon
 *  ships). "Send to Amazon" moves packets local -> FBA, matching a real shipment. */
export function InventoryPanel({ variantId, stock, amazonStock }: { variantId: string; stock: number; amazonStock: number }) {
  const [local, setLocal] = useState(stock);
  const [amazon, setAmazon] = useState(amazonStock);
  const [qty, setQty] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const send = () => {
    const n = parseInt(qty, 10) || 0;
    if (n <= 0) return;
    setError(null);
    start(async () => {
      const r = await transferToAmazonFba(variantId, n);
      if (!r.ok) { setError(r.error ?? "Failed"); return; }
      setLocal(r.stock ?? local);
      setAmazon(r.amazonStock ?? amazon);
      setQty("");
      router.refresh(); // keep the product form's local-stock field in sync
    });
  };

  return (
    <div className="rounded-xl border border-sand bg-white p-5">
      <h2 className="font-medium text-forest">Inventory</h2>
      <div className="mt-3 flex gap-6">
        <div><p className="text-xs uppercase tracking-wide text-stone">Local (you ship)</p><p className="text-2xl font-semibold text-forest">{local}</p></div>
        <div><p className="text-xs uppercase tracking-wide text-stone">Amazon FBA</p><p className="text-2xl font-semibold text-forest">{amazon}</p></div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-sm text-stone">Send to Amazon:</span>
        <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="packets"
          className="w-24 rounded-lg border border-sand px-2 py-1.5 text-sm" />
        <button onClick={send} disabled={pending || !(parseInt(qty, 10) > 0)}
          className="rounded-full bg-forest px-4 py-1.5 text-sm font-medium text-cream hover:bg-forest/90 disabled:opacity-50">
          {pending ? "Moving…" : "Move local → FBA"}
        </button>
      </div>
      <p className="mt-2 text-xs text-stone">FBM and web sales draw down Local; FBA sales draw down Amazon. Local stock is also edited on the form below.</p>
      {error && <p className="mt-2 text-sm text-clay">{error}</p>}
    </div>
  );
}
