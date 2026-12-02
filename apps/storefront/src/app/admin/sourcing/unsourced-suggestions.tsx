"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import type { UnsourcedItem } from "@/lib/buy-plan";
import { formatPrice } from "@/lib/format";
import { linkOffering } from "../actions";

/**
 * Restock candidates with no exact bulk source, each showing the closest
 * same-species bulk offering as a one-click link suggestion. Linking is a
 * judgement call (the suggestion may be a different cultivar), so it is proposed,
 * not applied automatically.
 */
export function UnsourcedSuggestions({ items }: { items: UnsourcedItem[] }) {
  const [linked, setLinked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const link = (offeringId: string, productId: string) =>
    start(async () => {
      setBusy(productId);
      try {
        await linkOffering(offeringId, productId);
        setLinked((p) => new Set([...p, productId]));
      } finally {
        setBusy(null);
      }
    });

  return (
    <ul className="mt-2 space-y-1.5 text-sm">
      {items.map((u) => (
        <li key={u.productId} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link href={`/admin/products/${u.productId}/edit`} className="font-medium text-moss hover:underline">{u.productName}</Link>
          <span className="text-xs text-stone">({u.stock === 0 ? "out" : u.stock}, {u.demand} sold)</span>
          {!u.suggestion ? (
            <span className="text-xs text-stone">no same-species bulk source</span>
          ) : linked.has(u.productId) ? (
            <span className="text-xs font-medium text-moss-600">Linked ✓</span>
          ) : (
            <>
              <span className="text-xs text-stone">
                closest: {u.suggestion.vendorName} · {u.suggestion.variety}
                {u.suggestion.packLabel ? ` · ${u.suggestion.packLabel}` : ""}
                {u.suggestion.costPer1000Cents != null ? ` · ${formatPrice(u.suggestion.costPer1000Cents)}/1k` : ""}
              </span>
              <button
                onClick={() => link(u.suggestion!.offeringId, u.productId)}
                disabled={pending}
                className="rounded-full border border-moss px-3 py-0.5 text-xs font-medium text-moss-600 transition hover:bg-moss hover:text-cream disabled:opacity-50"
              >
                {busy === u.productId ? "Linking…" : "Link"}
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
