"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { AdminProduct } from "@/lib/admin";
import { SUPPLIERS } from "@/lib/suppliers";
import { formatPrice } from "@/lib/format";
import { bulkSetEnabled, bulkSetSupplier, setProductEnabled, setProductSupplier } from "../actions";

export function ProductsTable({ products }: { products: AdminProduct[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();

  const toggleSel = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const allSelected = products.length > 0 && products.every((p) => selected.has(p.id));
  const toggleAll = () =>
    setSelected(allSelected ? new Set() : new Set(products.map((p) => p.id)));

  const run = (fn: () => Promise<void>) =>
    startTransition(async () => {
      await fn();
      router.refresh();
    });

  const bulk = (enabled: boolean) =>
    run(async () => {
      await bulkSetEnabled([...selected], enabled);
      setSelected(new Set());
    });

  const bulkSupplier = (supplier: string) =>
    run(async () => {
      await bulkSetSupplier([...selected], supplier);
      setSelected(new Set());
    });

  return (
    <div className="overflow-hidden rounded-xl border border-sand bg-white">
      {/* Bulk bar */}
      <div className="flex items-center gap-3 border-b border-sand bg-parchment px-4 py-2.5 text-sm">
        {selected.size > 0 ? (
          <>
            <span className="font-medium">{selected.size} selected</span>
            <button
              onClick={() => bulk(true)}
              disabled={pending}
              className="rounded-full bg-moss px-3 py-1 text-cream hover:bg-moss-600 disabled:opacity-50"
            >
              Enable
            </button>
            <button
              onClick={() => bulk(false)}
              disabled={pending}
              className="rounded-full border border-clay px-3 py-1 text-clay hover:bg-clay hover:text-cream disabled:opacity-50"
            >
              Disable
            </button>
            <select
              defaultValue=""
              disabled={pending}
              onChange={(e) => e.target.value && bulkSupplier(e.target.value)}
              className="rounded-full border border-sand bg-white px-3 py-1 text-xs outline-none"
            >
              <option value="">Set supplier…</option>
              {SUPPLIERS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <button onClick={() => setSelected(new Set())} className="text-stone hover:text-ink">
              Clear
            </button>
          </>
        ) : (
          <span className="text-stone">Select rows for bulk actions</span>
        )}
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-sand text-left text-xs uppercase tracking-wide text-stone">
            <th className="w-10 px-4 py-2.5">
              <input type="checkbox" checked={allSelected} onChange={toggleAll} className="accent-moss" />
            </th>
            <th className="px-2 py-2.5">Product</th>
            <th className="px-2 py-2.5">Source</th>
            <th className="px-2 py-2.5 text-right">Price</th>
            <th className="px-2 py-2.5 text-right">Units</th>
            <th className="px-2 py-2.5 text-right">Revenue</th>
            <th className="px-4 py-2.5 text-right">Status</th>
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.id} className="border-b border-sand/60 last:border-0 hover:bg-cream/50">
              <td className="px-4 py-2">
                <input
                  type="checkbox"
                  checked={selected.has(p.id)}
                  onChange={() => toggleSel(p.id)}
                  className="accent-moss"
                />
              </td>
              <td className="px-2 py-2">
                <div className="flex items-center gap-3">
                  <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded bg-parchment">
                    {p.image && <Image src={p.image} alt="" fill sizes="40px" className="object-cover" unoptimized />}
                  </div>
                  <div className="min-w-0">
                    <Link href={`/admin/products/${p.id}/edit`} className="block truncate font-medium text-forest hover:text-moss">
                      {p.name}
                    </Link>
                    {p.latinName && <span className="block truncate text-xs italic text-stone">{p.latinName}</span>}
                    <span className="text-xs text-stone">
                      {p.sku}
                      {p.category ? ` · ${p.category}` : ""} ·{" "}
                      <a href={`/product/${p.slug}`} target="_blank" rel="noreferrer" className="hover:text-moss">view ↗</a>
                    </span>
                  </div>
                </div>
              </td>
              <td className="px-2 py-2">
                <select
                  value={SUPPLIERS.includes(p.source) ? p.source : ""}
                  disabled={pending}
                  onChange={(e) => run(() => setProductSupplier(p.id, e.target.value))}
                  className="rounded border border-sand bg-white px-2 py-1 text-xs text-stone outline-none focus:border-moss"
                >
                  {!SUPPLIERS.includes(p.source) && <option value="">{p.source}</option>}
                  {SUPPLIERS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </td>
              <td className="px-2 py-2 text-right">{formatPrice(p.priceCents)}</td>
              <td className="px-2 py-2 text-right">{p.units || "-"}</td>
              <td className="px-2 py-2 text-right">{p.revenueCents ? formatPrice(p.revenueCents) : "-"}</td>
              <td className="px-4 py-2 text-right">
                <button
                  onClick={() => run(() => setProductEnabled(p.id, !p.enabled))}
                  disabled={pending}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition disabled:opacity-50 ${
                    p.enabled
                      ? "bg-moss/15 text-moss-600 hover:bg-moss/25"
                      : "bg-sand text-stone hover:bg-sand/70"
                  }`}
                >
                  {p.enabled ? "Enabled" : "Disabled"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
