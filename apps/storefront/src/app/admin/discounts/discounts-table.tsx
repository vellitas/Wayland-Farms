"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import type { DiscountView } from "@/lib/discounts";
import { formatPrice } from "@/lib/format";
import { toggleDiscount } from "../actions";

function describe(d: DiscountView): string {
  const amount = d.kind === "percent" ? `${d.value}% off` : `${formatPrice(d.value)} off`;
  const min = d.minSubtotalCents ? ` · min ${formatPrice(d.minSubtotalCents)}` : "";
  return amount + min;
}

function usage(d: DiscountView): string {
  return d.maxRedemptions ? `${d.timesRedeemed} / ${d.maxRedemptions}` : `${d.timesRedeemed}`;
}

function expiry(d: DiscountView): string {
  if (!d.expiresAt) return "—";
  return new Date(d.expiresAt * 1000).toLocaleDateString("en-US", { dateStyle: "medium" });
}

export function DiscountsTable({ discounts }: { discounts: DiscountView[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const toggle = (id: string, active: boolean) =>
    start(async () => {
      await toggleDiscount(id, active);
      router.refresh();
    });

  return (
    <div className="overflow-hidden rounded-xl border border-sand bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-sand text-left text-xs uppercase tracking-wide text-stone">
            <th className="px-4 py-2.5">Code</th>
            <th className="px-2 py-2.5">Discount</th>
            <th className="px-2 py-2.5 text-right">Used</th>
            <th className="px-2 py-2.5">Expires</th>
            <th className="px-4 py-2.5 text-right">Status</th>
          </tr>
        </thead>
        <tbody>
          {discounts.map((d) => (
            <tr key={d.id} className="border-b border-sand/60 last:border-0 hover:bg-cream/50">
              <td className="px-4 py-2.5 font-mono font-medium text-forest">{d.code}</td>
              <td className="px-2 py-2.5 text-ink">{describe(d)}</td>
              <td className="px-2 py-2.5 text-right text-stone">{usage(d)}</td>
              <td className="px-2 py-2.5 text-stone">{expiry(d)}</td>
              <td className="px-4 py-2.5 text-right">
                <button
                  onClick={() => toggle(d.id, !d.active)}
                  disabled={pending}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition disabled:opacity-50 ${
                    d.active
                      ? "bg-moss/15 text-moss-600 hover:bg-moss/25"
                      : "bg-sand text-stone hover:bg-sand/70"
                  }`}
                >
                  {d.active ? "Active" : "Inactive"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
