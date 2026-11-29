"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

export function ProductFilters({
  sources,
  categories,
  resultCount,
}: {
  sources: string[];
  categories: string[];
  resultCount: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.push(`${pathname}?${next.toString()}`);
  };

  const input = "rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss";

  return (
    <div className="flex flex-wrap items-center gap-3">
      <input
        type="search"
        defaultValue={params.get("q") ?? ""}
        placeholder="Search name, SKU, or latin name…"
        onChange={(e) => set("q", e.target.value)}
        className={`${input} min-w-56 flex-1`}
      />
      <select value={params.get("status") ?? "all"} onChange={(e) => set("status", e.target.value)} className={input}>
        <option value="all">All statuses</option>
        <option value="enabled">Enabled</option>
        <option value="disabled">Disabled</option>
        <option value="bestsellers">Has sales</option>
        <option value="unsold">Never sold</option>
      </select>
      <select value={params.get("source") ?? ""} onChange={(e) => set("source", e.target.value)} className={input}>
        <option value="">All sources</option>
        {sources.map((s) => (
          <option key={s} value={s}>{s}</option>
        ))}
      </select>
      <select value={params.get("category") ?? ""} onChange={(e) => set("category", e.target.value)} className={input}>
        <option value="">All categories</option>
        {categories.map((c) => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>
      <select value={params.get("sort") ?? "revenue"} onChange={(e) => set("sort", e.target.value)} className={input}>
        <option value="revenue">Top revenue</option>
        <option value="units">Top units</option>
        <option value="name">Name A–Z</option>
        <option value="price">Price high→low</option>
      </select>
      <span className="text-sm text-stone">{resultCount} results</span>
    </div>
  );
}
