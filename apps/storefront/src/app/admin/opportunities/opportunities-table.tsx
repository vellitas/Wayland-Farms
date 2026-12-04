"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Opportunity } from "@/lib/opportunities";
import { formatPrice } from "@/lib/format";

const CATS = ["All", "Pepper", "Tomato", "Herb", "Flower", "Corn", "Bean"];
type View = "all" | "carried" | "add";
type Sort = "clicks" | "margin";

export function OpportunitiesTable({ items, totalCurated }: { items: Opportunity[]; totalCurated: number }) {
  const [cat, setCat] = useState("All");
  const [view, setView] = useState<View>("carried");
  const [sort, setSort] = useState<Sort>("clicks");
  const [q, setQ] = useState("");

  const rows = useMemo(() => {
    let r = items;
    if (cat !== "All") r = r.filter((i) => i.category === cat);
    if (view === "carried") r = r.filter((i) => i.carried);
    if (view === "add") r = r.filter((i) => !i.carried);
    const needle = q.trim().toLowerCase();
    if (needle) r = r.filter((i) => (i.productName ?? i.title).toLowerCase().includes(needle) || i.title.toLowerCase().includes(needle));
    return r.slice().sort((a, b) =>
      sort === "margin"
        ? (b.marginPct ?? -1) - (a.marginPct ?? -1) || b.clicks - a.clicks
        : b.clicks - a.clicks,
    );
  }, [items, cat, view, sort, q]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select value={cat} onChange={(e) => setCat(e.target.value)} className="rounded-lg border border-sand px-2 py-1.5">
          {CATS.map((c) => <option key={c}>{c}</option>)}
        </select>
        <div className="inline-flex rounded-lg border border-sand p-0.5">
          {([["carried", "You carry"], ["add", "Add candidates"], ["all", "All"]] as [View, string][]).map(([v, label]) => (
            <button key={v} onClick={() => setView(v)} className={`rounded-md px-3 py-1 ${view === v ? "bg-forest text-cream" : "text-stone hover:text-ink"}`}>{label}</button>
          ))}
        </div>
        <div className="inline-flex rounded-lg border border-sand p-0.5">
          {([["clicks", "Popularity"], ["margin", "Margin"]] as [Sort, string][]).map(([s, label]) => (
            <button key={s} onClick={() => setSort(s)} className={`rounded-md px-3 py-1 ${sort === s ? "bg-moss text-cream" : "text-stone hover:text-ink"}`}>{label}</button>
          ))}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="ml-auto rounded-lg border border-sand px-3 py-1.5" />
        <span className="text-xs text-stone">{rows.length} shown · {totalCurated} curated</span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-sand bg-white">
        <table className="w-full text-sm">
          <thead className="border-b border-sand bg-cream/40 text-left text-xs uppercase tracking-wide text-stone">
            <tr>
              <th className="px-3 py-2">Variety / listing</th>
              <th className="px-3 py-2">Cat</th>
              <th className="px-3 py-2 text-right">Clicks 360d</th>
              <th className="px-3 py-2 text-right">Market $</th>
              <th className="px-3 py-2 text-right">Our $</th>
              <th className="px-3 py-2 text-right">Margin</th>
              <th className="px-3 py-2 text-right">Rating</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((i, idx) => (
              <tr key={`${i.asin}-${idx}`} className={`border-t border-sand/60 ${i.carried ? "" : "bg-ochre/5"}`}>
                <td className="px-3 py-1.5">
                  {i.carried && i.productSlug ? (
                    <Link href={`/product/${i.productSlug}`} className="font-medium text-forest hover:text-moss">{i.productName}</Link>
                  ) : (
                    <a href={`https://www.amazon.com/dp/${i.asin}`} target="_blank" rel="noreferrer" className="text-ink hover:text-moss" title={i.title}>
                      {i.title.length > 72 ? i.title.slice(0, 72) + "…" : i.title}
                    </a>
                  )}
                  {i.carried
                    ? <span className="ml-2 rounded-full bg-moss/15 px-2 py-0.5 text-[11px] font-medium text-moss-600">you carry{i.sourced ? " · sourced" : ""}</span>
                    : i.brand ? <span className="ml-2 text-[11px] text-stone">{i.brand}</span> : null}
                </td>
                <td className="px-3 py-1.5 text-stone">{i.category}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{i.clicks.toLocaleString()}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-stone">{i.marketPriceCents != null ? formatPrice(i.marketPriceCents) : ""}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{i.ourPriceCents != null ? formatPrice(i.ourPriceCents) : ""}</td>
                <td className={`px-3 py-1.5 text-right tabular-nums font-medium ${i.marginPct != null && i.marginPct >= 0.7 ? "text-moss-600" : "text-ink"}`}>{i.marginPct != null ? `${Math.round(i.marginPct * 100)}%` : ""}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-stone">{i.rating != null ? i.rating.toFixed(1) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
