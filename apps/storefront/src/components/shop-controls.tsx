"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { MaturityBucket } from "@/lib/types";

type MaturityFacet = { key: MaturityBucket; label: string; count: number };

function useSetParam() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (mutate: (p: URLSearchParams) => void) => {
    const next = new URLSearchParams(params.toString());
    mutate(next);
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  };
}

export function ShopFilters({
  maturity,
  organicCount,
}: {
  maturity: MaturityFacet[];
  organicCount: number;
}) {
  const params = useSearchParams();
  const setParam = useSetParam();
  const activeMaturity = params.getAll("maturity");
  const organic = params.get("organic") === "1";

  const toggleMaturity = (key: string) =>
    setParam((p) => {
      const current = p.getAll("maturity");
      p.delete("maturity");
      const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
      next.forEach((k) => p.append("maturity", k));
    });

  return (
    <aside className="space-y-8">
      <div>
        <h3 className="text-sm font-semibold uppercase tracking-wide text-forest">Days to maturity</h3>
        <ul className="mt-3 space-y-2">
          {maturity.map((m) => (
            <li key={m.key}>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-ink/80">
                <input
                  type="checkbox"
                  checked={activeMaturity.includes(m.key)}
                  onChange={() => toggleMaturity(m.key)}
                  className="h-4 w-4 accent-moss"
                  disabled={m.count === 0}
                />
                <span className={m.count === 0 ? "text-stone/50" : ""}>{m.label}</span>
                <span className="ml-auto text-xs text-stone">{m.count}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h3 className="text-sm font-semibold uppercase tracking-wide text-forest">Growing</h3>
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-ink/80">
          <input
            type="checkbox"
            checked={organic}
            onChange={() => setParam((p) => (organic ? p.delete("organic") : p.set("organic", "1")))}
            className="h-4 w-4 accent-moss"
          />
          <span>Organic</span>
          <span className="ml-auto text-xs text-stone">{organicCount}</span>
        </label>
      </div>

      {(activeMaturity.length > 0 || organic) && (
        <button
          onClick={() => setParam((p) => {
            p.delete("maturity");
            p.delete("organic");
          })}
          className="text-sm font-medium text-clay hover:underline"
        >
          Clear filters
        </button>
      )}
    </aside>
  );
}

export function SortSelect() {
  const params = useSearchParams();
  const setParam = useSetParam();
  return (
    <select
      value={params.get("sort") ?? "featured"}
      onChange={(e) => setParam((p) => p.set("sort", e.target.value))}
      className="rounded-full border border-sand bg-white px-4 py-2 text-sm outline-none focus:border-moss"
    >
      <option value="featured">Featured</option>
      <option value="maturity">Earliest maturity</option>
      <option value="price-asc">Price: low to high</option>
      <option value="price-desc">Price: high to low</option>
      <option value="name">Name A–Z</option>
    </select>
  );
}
