"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCompare } from "@/lib/compare/compare-context";

// Don't float the bar over purchase/account/admin flows (it overlaps CTAs on mobile).
const HIDE_ON = ["/cart", "/checkout", "/account", "/admin", "/compare"];

/** Floating bar shown when varieties are selected to compare. */
export function CompareBar() {
  const { items, remove, clear, ready } = useCompare();
  const pathname = usePathname();
  if (!ready || items.length === 0) return null;
  if (HIDE_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-sand bg-white/95 backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
        <span className="font-medium text-forest">Compare</span>
        <ul className="flex flex-wrap gap-2">
          {items.map((it) => (
            <li key={it.productId} className="flex items-center gap-1 rounded-full bg-parchment px-2.5 py-1 text-xs">
              {it.name}
              <button onClick={() => remove(it.productId)} aria-label={`Remove ${it.name}`} className="text-stone hover:text-clay">×</button>
            </li>
          ))}
        </ul>
        <div className="ml-auto flex items-center gap-3">
          <button onClick={clear} className="text-xs text-stone hover:text-clay">Clear</button>
          <Link href="/compare" className="rounded-full bg-forest px-4 py-1.5 text-sm font-medium text-cream hover:bg-moss">
            Compare {items.length}
          </Link>
        </div>
      </div>
    </div>
  );
}
