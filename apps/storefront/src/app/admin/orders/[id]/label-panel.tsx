"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ServiceRate } from "@/lib/easypost";
import { formatPrice } from "@/lib/format";
import { getOrderRates, buyOrderLabel, markShippedNoLabel, refundOrderLabel } from "../../actions";

export function LabelPanel({
  orderId,
  labelUrl,
  tracking,
  labelService,
  customerMethod,
  paidCents,
}: {
  orderId: string;
  labelUrl: string | null;
  tracking: string | null;
  labelService: string | null;
  customerMethod: string | null;
  paidCents: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [rates, setRates] = useState<ServiceRate[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const untracked = /no tracking|first.?class|stamp/i.test(customerMethod ?? "") || (paidCents > 0 && paidCents < 400);
  const working = pending || busy !== null;

  const run = (marker: string, fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null); setBusy(marker);
      try {
        const res = await fn();
        if (!res.ok) setError(res.error ?? "Something went wrong.");
        else router.refresh();
      } finally { setBusy(null); }
    });

  const loadRates = () =>
    start(async () => {
      setError(null); setBusy("rates");
      try {
        const res = await getOrderRates(orderId);
        if (!res.ok) setError(res.error ?? "Could not load rates.");
        else setRates(res.services ?? []);
      } finally { setBusy(null); }
    });

  const hasLabel = Boolean(labelUrl) || Boolean(labelService);

  return (
    <section className="rounded-xl border border-sand bg-white p-5">
      <h2 className="font-medium text-forest">Shipping</h2>

      {/* What the customer paid for */}
      <p className="mt-2 text-sm text-stone">
        Customer selected{" "}
        <span className="font-medium text-ink">{customerMethod || (untracked ? "First-Class Mail, no tracking" : "a tracked option")}</span>
        {paidCents > 0 && <> · paid {formatPrice(paidCents)}</>}
      </p>

      {hasLabel ? (
        <div className="mt-3 space-y-2 text-sm">
          {labelService && <p className="text-stone">Shipped via <span className="font-medium text-ink">{labelService}</span></p>}
          {tracking && <p className="text-stone">Tracking: <span className="font-medium text-ink">{tracking}</span></p>}
          <div className="flex flex-wrap gap-3 pt-1">
            {labelUrl && (
              <a href={labelUrl} target="_blank" rel="noreferrer" className="inline-block rounded-full bg-forest px-5 py-2 font-medium text-cream hover:bg-ink">View / print label</a>
            )}
            {tracking && (
              <button onClick={() => run("refund", () => refundOrderLabel(orderId))} disabled={working} className="rounded-full border border-clay px-5 py-2 font-medium text-clay transition hover:bg-clay hover:text-cream disabled:opacity-50">
                {busy === "refund" ? "Refunding…" : "Refund / void label"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {untracked && (
            <div>
              <button onClick={() => run("stamp", () => markShippedNoLabel(orderId))} disabled={working} className="rounded-full bg-moss px-5 py-2 font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
                {busy === "stamp" ? "Marking…" : "Mark shipped: First-Class stamp (no tracking)"}
              </button>
              <p className="mt-2 text-xs text-stone">This is what the customer paid for. Apply postage by stamp; no carrier label is purchased.</p>
            </div>
          )}

          <div className={untracked ? "border-t border-sand pt-3" : ""}>
            <p className="text-sm text-stone">
              {untracked ? "Prefer to add tracking? Buy a label (an upgrade over what they paid for):" : "Buy the tracked label the customer paid for, or choose another service:"}
            </p>
            {rates === null ? (
              <button onClick={loadRates} disabled={working} className="mt-2 rounded-full border border-moss px-5 py-2 text-sm font-medium text-moss-600 transition hover:bg-moss hover:text-cream disabled:opacity-50">
                {busy === "rates" ? "Loading…" : "Load label options"}
              </button>
            ) : rates.length === 0 ? (
              <p className="mt-2 text-sm text-stone">No carrier rates were returned for this order.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {rates.map((r, i) => (
                  <li key={r.service} className="flex items-center justify-between gap-3 rounded-lg border border-sand px-3 py-2 text-sm">
                    <span>
                      <span className="font-medium text-ink">{r.label}</span>
                      <span className="text-stone"> · {formatPrice(r.cents)} · {r.minDays}-{r.maxDays} days</span>
                      {i === 0 && <span className="ml-2 rounded-full bg-moss/15 px-2 py-0.5 text-xs text-moss-600">cheapest</span>}
                    </span>
                    <button onClick={() => run(r.service, () => buyOrderLabel(orderId, r.service))} disabled={working} className="shrink-0 rounded-full bg-moss px-4 py-1.5 text-xs font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
                      {busy === r.service ? "Buying…" : "Buy"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-clay">{error}</p>}
    </section>
  );
}
