"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import type { PricingSuggestion } from "@/lib/pricing";
import { formatPrice } from "@/lib/format";
import { applyPrice, applyPriceBatch } from "../actions";

const RULE_LABEL: Record<PricingSuggestion["rule"], string> = {
  below_margin: "Below margin",
  demand: "Demand headroom",
  market_floor: "Below market floor",
};
const RULE_STYLE: Record<PricingSuggestion["rule"], string> = {
  below_margin: "bg-clay/10 text-clay",
  demand: "bg-moss/15 text-moss-600",
  market_floor: "bg-ochre/15 text-ink",
};

export function PricingTable({ rows }: { rows: PricingSuggestion[] }) {
  // Editable proposed price per row (in dollars string), seeded from the suggestion.
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, (r.suggestedCents / 100).toFixed(2)])),
  );
  const [selected, setSelected] = useState<Set<string>>(() => new Set(rows.map((r) => r.id)));
  const [applied, setApplied] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"all" | string | null>(null);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  const working = pending || busy !== null;
  const centsFor = (id: string) => Math.round((parseFloat(prices[id] || "0") || 0) * 100);

  const toggle = (id: string) =>
    setSelected((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const pendingSelected = useMemo(
    () => rows.filter((r) => selected.has(r.id) && !applied.has(r.id)),
    [rows, selected, applied],
  );

  const applyOne = (id: string) =>
    start(async () => {
      setErr(null);
      setBusy(id);
      try {
        await applyPrice(id, centsFor(id));
        setApplied((p) => new Set([...p, id]));
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    });

  const applySelected = () =>
    start(async () => {
      setErr(null);
      setBusy("all");
      try {
        const items = pendingSelected.map((r) => ({ id: r.id, cents: centsFor(r.id) })).filter((x) => x.cents > 0);
        if (items.length === 0) return;
        await applyPriceBatch(items);
        setApplied((p) => new Set([...p, ...items.map((i) => i.id)]));
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    });

  return (
    <div>
      <div className="sticky top-0 z-10 mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-moss/30 bg-parchment px-4 py-3">
        <button
          onClick={applySelected}
          disabled={working || pendingSelected.length === 0}
          className="rounded-full bg-moss px-5 py-2 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
        >
          {busy === "all" ? "Applying…" : `Apply ${pendingSelected.length} selected`}
        </button>
        <span className="text-sm text-stone">
          {applied.size > 0 && `${applied.size} applied · `}Review each proposal, untick any you want to skip, edit a price if you like, then apply.
        </span>
        {err && <span className="text-sm text-clay">{err}</span>}
      </div>

      <div className="space-y-3">
        {rows.map((r) => {
          const isApplied = applied.has(r.id);
          const cents = centsFor(r.id);
          const delta = cents - r.currentCents;
          return (
            <div key={r.id} className={`rounded-xl border bg-white p-4 ${isApplied ? "border-moss/40" : "border-sand"}`}>
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={selected.has(r.id)}
                  disabled={isApplied}
                  onChange={() => toggle(r.id)}
                  className="mt-1 accent-moss"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/admin/products/${r.id}/edit`} className="font-medium text-forest hover:text-moss">
                      {r.name}
                    </Link>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${RULE_STYLE[r.rule]}`}>{RULE_LABEL[r.rule]}</span>
                    {isApplied && <span className="rounded-full bg-moss/15 px-2 py-0.5 text-xs font-medium text-moss-600">Applied ✓</span>}
                    {r.units30d > 0 && <span className="rounded-full bg-sand px-2 py-0.5 text-xs text-stone">{r.units30d} sold / 30d</span>}
                  </div>
                  <p className="mt-1.5 text-sm text-stone">{r.reason}</p>

                  <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                    <span className="text-stone">
                      Now <span className="font-medium text-ink">{formatPrice(r.currentCents)}</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="text-stone">New</span>
                      <span className="text-stone">$</span>
                      <input
                        type="number"
                        step="0.01"
                        value={prices[r.id]}
                        disabled={isApplied}
                        onChange={(e) => setPrices((p) => ({ ...p, [r.id]: e.target.value }))}
                        className="w-20 rounded-lg border border-sand px-2 py-1 text-sm outline-none focus:border-moss disabled:opacity-60"
                      />
                      {delta !== 0 && (
                        <span className={delta > 0 ? "text-moss-600" : "text-clay"}>
                          {delta > 0 ? "+" : ""}{formatPrice(delta)}
                        </span>
                      )}
                    </span>
                    {r.currentMarginCents != null && r.suggestedMarginCents != null && (
                      <span className="text-stone">
                        Margin <span className="font-medium text-ink">{formatPrice(r.currentMarginCents)}</span> →{" "}
                        <span className="font-medium text-moss-600">{formatPrice(r.suggestedMarginCents)}</span>
                      </span>
                    )}
                    {r.monthlyUpsideCents > 0 && (
                      <span className="text-stone">
                        Upside <span className="font-medium text-moss-600">{formatPrice(r.monthlyUpsideCents)}/mo</span>
                      </span>
                    )}
                  </div>

                  {r.packetMode != null && r.bulkCostPer1000Cents != null && (
                    <p className="mt-2 rounded-lg bg-parchment px-3 py-1.5 text-xs text-stone">
                      Bulk source: {r.bulkVendor} at {formatPrice(r.bulkCostPer1000Cents)}/1,000 seeds
                      {r.bulkMatchType === "species" && " (same-species estimate)"}.{" "}
                      {r.packetMode === "weight" ? (
                        <span className="font-medium text-moss-600">Large seed: pack by weight (oz)</span>
                      ) : (
                        <>
                          Recommended packet:{" "}
                          <span className="font-medium text-moss-600">{r.packetSeeds} seeds</span>{" "}
                          (seed cost {formatPrice(Math.round((r.bulkCostPer1000Cents * (r.packetSeeds ?? 0)) / 1000))}/packet
                          {r.packetWeightGrams != null && `, weigh ≈ ${r.packetWeightGrams} g`}).
                        </>
                      )}
                    </p>
                  )}
                </div>

                {!isApplied && (
                  <button
                    onClick={() => applyOne(r.id)}
                    disabled={working || cents <= 0}
                    className="shrink-0 rounded-full border border-moss px-4 py-1.5 text-sm font-medium text-moss-600 transition hover:bg-moss hover:text-cream disabled:opacity-50"
                  >
                    Apply
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
