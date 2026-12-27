"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ServiceRate } from "@/lib/easypost";
import { formatPrice } from "@/lib/format";
import { parseTracking } from "@/lib/tracking";
import { getOrderRates, buyOrderLabel, markShippedNoLabel, refundOrderLabel, saveShipment } from "../../actions";

export function LabelPanel({
  orderId,
  labelUrl,
  tracking,
  labelService,
  customerMethod,
  paidCents,
  shipped,
}: {
  orderId: string;
  labelUrl: string | null;
  tracking: string | null;
  labelService: string | null;
  customerMethod: string | null;
  paidCents: number;
  shipped: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [rates, setRates] = useState<ServiceRate[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [weight, setWeight] = useState(""); // oz; blank = use the item estimate
  const [envelope, setEnvelope] = useState("Flat"); // Flat (large envelope) | Letter

  // Manual tracking entry (orders shipped outside the label flow, e.g. Amazon) or a correction.
  const [editing, setEditing] = useState(false);
  const [mNum, setMNum] = useState(tracking ?? "");
  const [mMethod, setMMethod] = useState(labelService || customerMethod || "");
  const [mShip, setMShip] = useState(!shipped);

  const untracked = /no tracking|first.?class|stamp/i.test(customerMethod ?? "") || (paidCents > 0 && paidCents < 400);
  const isFirstClass = /first/i.test(labelService ?? "");
  const refundable = Boolean(labelUrl) && Boolean(tracking) && !isFirstClass;
  const working = pending || busy !== null;
  const weightOz = weight.trim() ? parseFloat(weight) : undefined;
  const parcels = tracking ? parseTracking(tracking) : [];

  const run = (marker: string, fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null); setBusy(marker);
      try {
        const res = await fn();
        if (!res.ok) setError(res.error ?? "Something went wrong.");
        else { setEditing(false); router.refresh(); }
      } finally { setBusy(null); }
    });

  const loadRates = () =>
    start(async () => {
      setError(null); setBusy("rates");
      try {
        const res = await getOrderRates(orderId, weightOz, envelope);
        if (!res.ok) setError(res.error ?? "Could not load rates.");
        else {
          setRates(res.services ?? []);
          if (!weight.trim() && res.estimatedOz) setWeight(String(res.estimatedOz)); // prefill with the estimate
        }
      } finally { setBusy(null); }
    });

  const hasLabel = Boolean(labelUrl) || Boolean(labelService);
  const shipMethod = labelService || customerMethod; // what it actually shipped as
  // Show the shipment summary whenever we have a label or any tracking/shipped state.
  const showSummary = hasLabel || Boolean(tracking) || shipped;

  const manualForm = (
    <div className="mt-3 space-y-2 rounded-lg border border-sand bg-parchment/50 p-3">
      <label className="block text-xs font-medium uppercase tracking-wide text-stone">
        Tracking number
        <input value={mNum} onChange={(e) => setMNum(e.target.value)} placeholder="e.g. 9400 1000…"
          className="mt-1 block w-full rounded-lg border border-sand bg-white px-2 py-1.5 text-sm text-ink outline-none focus:border-moss" />
      </label>
      <label className="block text-xs font-medium uppercase tracking-wide text-stone">
        Shipping method
        <input value={mMethod} onChange={(e) => setMMethod(e.target.value)} placeholder="USPS Ground Advantage"
          className="mt-1 block w-full rounded-lg border border-sand bg-white px-2 py-1.5 text-sm text-ink outline-none focus:border-moss" />
      </label>
      {!shipped && (
        <label className="flex items-center gap-2 text-sm text-ink/80">
          <input type="checkbox" checked={mShip} onChange={(e) => setMShip(e.target.checked)} className="h-4 w-4 accent-moss" />
          Mark shipped and email the customer
        </label>
      )}
      <div className="flex gap-2 pt-1">
        <button
          onClick={() => run("manual", () => saveShipment(orderId, { trackingNumber: mNum, shippingMethod: mMethod, markShipped: !shipped && mShip }))}
          disabled={working}
          className="rounded-full bg-moss px-4 py-1.5 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
          {busy === "manual" ? "Saving…" : "Save tracking"}
        </button>
        <button onClick={() => setEditing(false)} disabled={working} className="text-sm text-stone hover:text-ink">Cancel</button>
      </div>
    </div>
  );

  return (
    <section className="rounded-xl border border-sand bg-white p-5">
      <h2 className="font-medium text-forest">Shipping</h2>

      {/* What the customer paid for */}
      <p className="mt-2 text-sm text-stone">
        Customer selected{" "}
        <span className="font-medium text-ink">{customerMethod || (untracked ? "First-Class Mail, no tracking" : "a tracked option")}</span>
        {paidCents > 0 && <> · paid {formatPrice(paidCents)}</>}
      </p>

      {showSummary ? (
        <div className="mt-3 space-y-2 text-sm">
          {shipMethod && <p className="text-stone">Shipped via <span className="font-medium text-ink">{shipMethod}</span></p>}
          {tracking ? (
            <p className="text-stone">
              {isFirstClass ? "Routing barcode" : "Tracking"}:{" "}
              {parcels.length ? parcels.map((t, i) => (
                <span key={t.number}>
                  {i > 0 ? ", " : ""}
                  <a href={t.url} target="_blank" rel="noopener noreferrer" className="font-medium text-moss hover:underline">{t.carrier}: {t.number}</a>
                </span>
              )) : <span className="font-medium text-ink">{tracking}</span>}
            </p>
          ) : (
            <p className="text-stone">No tracking recorded.</p>
          )}

          {!editing && (
            <div className="flex flex-wrap gap-3 pt-1">
              {labelUrl && (
                <a href={labelUrl} target="_blank" rel="noreferrer" className="inline-block rounded-full bg-forest px-5 py-2 font-medium text-cream hover:bg-ink">View / print label</a>
              )}
              {refundable && (
                <button onClick={() => run("refund", () => refundOrderLabel(orderId))} disabled={working} className="rounded-full border border-clay px-5 py-2 font-medium text-clay transition hover:bg-clay hover:text-cream disabled:opacity-50">
                  {busy === "refund" ? "Refunding…" : "Refund / void label"}
                </button>
              )}
              <button onClick={() => { setMNum(tracking ?? ""); setMMethod(shipMethod ?? ""); setEditing(true); }} disabled={working} className="text-sm text-stone underline hover:text-ink disabled:opacity-50">
                Edit tracking
              </button>
            </div>
          )}
          {editing && manualForm}
          {labelUrl && isFirstClass && (
            <p className="text-xs text-stone">First-Class Mail postage is non-refundable (USPS policy), so this label can&rsquo;t be voided. The postage stays valid, just print and ship.</p>
          )}
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <div>
            <p className="text-sm text-stone">
              {untracked
                ? "Buy the First-Class Mail label (printable 4x6, matches what the customer paid), or a tracked upgrade:"
                : "Buy the tracked label the customer paid for, or choose another service:"}
            </p>

            {/* Weight + envelope: drive the rate from the real package, not an estimate. */}
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="text-xs font-medium uppercase tracking-wide text-stone">
                Weight (oz)
                <input
                  type="number" step="0.1" min="0.1" value={weight} onChange={(e) => setWeight(e.target.value)}
                  placeholder="est." className="mt-1 block w-24 rounded-lg border border-sand px-2 py-1.5 text-sm text-ink outline-none focus:border-moss"
                />
              </label>
              <label className="text-xs font-medium uppercase tracking-wide text-stone">
                Envelope
                <select value={envelope} onChange={(e) => setEnvelope(e.target.value)} className="mt-1 block rounded-lg border border-sand px-2 py-1.5 text-sm text-ink outline-none focus:border-moss">
                  <option value="Flat">Large envelope / flat</option>
                  <option value="Letter">Letter (thin, under 3.5 oz)</option>
                </select>
              </label>
              <button onClick={loadRates} disabled={working} className="rounded-full bg-moss px-5 py-2 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
                {busy === "rates" ? "Pricing…" : rates === null ? "Get rates" : "Re-rate"}
              </button>
            </div>
            <p className="mt-1 text-xs text-stone">First-Class covers up to 13 oz. Leave weight blank to use the estimate from the items.</p>

            {rates === null ? null : rates.length === 0 ? (
              <p className="mt-2 text-sm text-stone">No carrier rates were returned for this weight/envelope.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {rates.map((r) => {
                  const rFirst = r.service === "First";
                  return (
                    <li key={r.service} className="flex items-center justify-between gap-3 rounded-lg border border-sand px-3 py-2 text-sm">
                      <span>
                        <span className="font-medium text-ink">{r.label}</span>
                        <span className="text-stone"> · {formatPrice(r.cents)} · {r.minDays}-{r.maxDays} days</span>
                        {untracked && rFirst && <span className="ml-2 rounded-full bg-moss/15 px-2 py-0.5 text-xs text-moss-600">matches paid</span>}
                      </span>
                      <button onClick={() => run(r.service, () => buyOrderLabel(orderId, r.service, weightOz, envelope))} disabled={working} className="shrink-0 rounded-full bg-moss px-4 py-1.5 text-xs font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
                        {busy === r.service ? "Buying…" : "Buy"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Shipped outside the label flow (e.g. Amazon), or a physical stamp. */}
          <div className="border-t border-sand pt-3">
            {editing ? manualForm : (
              <div className="flex flex-wrap gap-4">
                <button onClick={() => { setMNum(""); setMMethod(customerMethod ?? ""); setMShip(true); setEditing(true); }} disabled={working} className="text-sm text-stone underline hover:text-ink disabled:opacity-50">
                  Enter tracking manually
                </button>
                {untracked && (
                  <button onClick={() => run("stamp", () => markShippedNoLabel(orderId))} disabled={working} className="text-sm text-stone underline hover:text-ink disabled:opacity-50">
                    {busy === "stamp" ? "Marking…" : "Mark shipped with a stamp (no label)"}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-clay">{error}</p>}
    </section>
  );
}
