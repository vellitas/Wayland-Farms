"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { AdminBundle, CatalogItem } from "@/lib/bundles";
import { formatPrice } from "@/lib/format";
import { createBundle, updateBundle, assembleBundle, setBundleEnabled, deleteBundle } from "./actions";

const TARGET = 0.8;
const nicePrice = (cost: number) => Math.max(Math.ceil((cost / (1 - TARGET)) / 100) * 100 - 1, 499);

type Row = { productId: string; name: string; quantity: number; costCents: number | null };

export function BundleBuilder({ catalog, bundles }: { catalog: CatalogItem[]; bundles: AdminBundle[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [theme, setTheme] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [price, setPrice] = useState(0);
  const [touchedPrice, setTouchedPrice] = useState(false);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");

  const costById = useMemo(() => new Map(catalog.map((c) => [c.id, c.costCents])), [catalog]);
  const cost = rows.reduce((s, r) => s + (r.costCents ?? 0) * r.quantity, 0);
  const effPrice = touchedPrice ? price : nicePrice(cost);
  const margin = effPrice > 0 ? (effPrice - cost) / effPrice : 0;

  const matches = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!n) return [];
    return catalog.filter((c) => c.name.toLowerCase().includes(n) && !rows.some((r) => r.productId === c.id)).slice(0, 8);
  }, [catalog, q, rows]);

  function reset() { setEditingId(null); setName(""); setTheme(""); setRows([]); setPrice(0); setTouchedPrice(false); setQ(""); setErr(""); }
  function add(c: CatalogItem) { setRows((r) => [...r, { productId: c.id, name: c.name, quantity: 1, costCents: c.costCents }]); setQ(""); }
  function loadForEdit(b: AdminBundle) {
    setEditingId(b.id); setName(b.name); setTheme(b.theme ?? "");
    setRows(b.components.map((c) => ({ productId: c.productId, name: c.name, quantity: c.quantity, costCents: costById.get(c.productId) ?? c.costCents })));
    setPrice(b.priceCents ?? 0); setTouchedPrice(true); setErr("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function save() {
    setErr("");
    const input = { name, theme, priceCents: effPrice, components: rows.map((r) => ({ productId: r.productId, quantity: r.quantity })) };
    start(async () => {
      try { editingId ? await updateBundle(editingId, input) : await createBundle(input); reset(); router.refresh(); }
      catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    });
  }

  return (
    <div className="space-y-6">
      {/* Builder */}
      <div className="rounded-xl border border-sand bg-white p-5">
        <h2 className="font-medium text-forest">{editingId ? "Edit bundle" : "New bundle"}</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="text-xs font-medium uppercase tracking-wide text-stone">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Peruvian Chile Collection" className="mt-1 w-full rounded-lg border border-sand px-3 py-2 text-sm" /></label>
          <label className="block"><span className="text-xs font-medium uppercase tracking-wide text-stone">Theme (optional)</span>
            <input value={theme} onChange={(e) => setTheme(e.target.value)} placeholder="cuisine: Peruvian" className="mt-1 w-full rounded-lg border border-sand px-3 py-2 text-sm" /></label>
        </div>

        <div className="mt-4">
          <span className="text-xs font-medium uppercase tracking-wide text-stone">Items</span>
          {rows.length > 0 && (
            <ul className="mt-1.5 space-y-1">
              {rows.map((r, i) => (
                <li key={r.productId} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 text-ink">{r.name}</span>
                  <span className="text-xs text-stone">{r.costCents != null ? formatPrice(r.costCents) : "no cost"}</span>
                  <input type="number" min={1} value={r.quantity} onChange={(e) => setRows((rs) => rs.map((x, j) => j === i ? { ...x, quantity: Math.max(1, Number(e.target.value)) } : x))} className="w-14 rounded border border-sand px-2 py-1 text-xs" />
                  <button onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} className="text-xs text-clay hover:underline">remove</button>
                </li>
              ))}
            </ul>
          )}
          <div className="relative mt-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a variety to add…" className="w-full rounded-lg border border-sand px-3 py-2 text-sm" />
            {matches.length > 0 && (
              <div className="absolute z-10 mt-1 w-full rounded-lg border border-sand bg-white shadow-lg">
                {matches.map((c) => (
                  <button key={c.id} onClick={() => add(c)} className="flex w-full items-center justify-between px-3 py-1.5 text-left text-sm hover:bg-parchment">
                    <span>{c.name} <span className="text-xs text-stone">[{c.cat}]</span></span>
                    <span className="text-xs text-stone">{c.costCents != null ? formatPrice(c.costCents) : "no cost"}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-4 border-t border-sand pt-3 text-sm">
          <div><span className="block text-xs text-stone">Cost</span><span className="font-medium">{formatPrice(cost)}</span></div>
          <label className="block"><span className="block text-xs text-stone">Price</span>
            <input type="number" step="0.01" value={(effPrice / 100).toFixed(2)} onChange={(e) => { setTouchedPrice(true); setPrice(Math.round(parseFloat(e.target.value || "0") * 100)); }} className="w-24 rounded border border-sand px-2 py-1" /></label>
          <div><span className="block text-xs text-stone">Margin (target 80%)</span><span className={`font-semibold ${margin >= TARGET ? "text-moss-600" : "text-clay"}`}>{Math.round(margin * 100)}%</span></div>
          {touchedPrice && <button onClick={() => { setTouchedPrice(false); }} className="text-xs text-moss hover:underline">reset to 80%</button>}
          <div className="ml-auto flex gap-2">
            {editingId && <button onClick={reset} className="rounded-lg border border-sand px-4 py-2 text-sm">Cancel</button>}
            <button onClick={save} disabled={pending || rows.length < 2 || !name.trim()} className="rounded-lg bg-forest px-4 py-2 text-sm font-medium text-cream hover:bg-moss disabled:opacity-50">
              {pending ? "Saving…" : editingId ? "Save bundle" : "Create bundle (draft)"}
            </button>
          </div>
        </div>
        {err && <p className="mt-2 text-sm text-clay">{err}</p>}
      </div>

      {/* Existing bundles */}
      <div className="overflow-x-auto rounded-xl border border-sand bg-white">
        <table className="w-full text-sm">
          <thead className="border-b border-sand bg-cream/40 text-left text-xs uppercase tracking-wide text-stone">
            <tr><th className="px-3 py-2">Bundle</th><th className="px-3 py-2 text-right">Price</th><th className="px-3 py-2 text-right">Cost</th><th className="px-3 py-2 text-right">Margin</th><th className="px-3 py-2 text-right">Packed</th><th className="px-3 py-2">Prepackage</th><th className="px-3 py-2"></th></tr>
          </thead>
          <tbody>
            {bundles.map((b) => <BundleRow key={b.id} b={b} onEdit={() => loadForEdit(b)} />)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BundleRow({ b, onEdit }: { b: AdminBundle; onEdit: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [qty, setQty] = useState(1);
  const [err, setErr] = useState("");
  const act = (fn: () => Promise<void>) => start(async () => { try { setErr(""); await fn(); router.refresh(); } catch (e) { setErr(e instanceof Error ? e.message : "Failed"); } });

  return (
    <tr className="border-t border-sand/60 align-top">
      <td className="px-3 py-2">
        <Link href={`/product/${b.slug}`} className="font-medium text-forest hover:text-moss">{b.name}</Link>
        {b.enabled ? <span className="ml-2 rounded-full bg-moss/15 px-2 py-0.5 text-[11px] font-medium text-moss-600">live</span> : <span className="ml-2 rounded-full bg-sand px-2 py-0.5 text-[11px] text-stone">draft</span>}
        <p className="mt-0.5 text-xs text-stone">{b.components.map((c) => `${c.name}${c.quantity > 1 ? ` x${c.quantity}` : ""}`).join(" · ")}</p>
        {err && <p className="text-xs text-clay">{err}</p>}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{b.priceCents != null ? formatPrice(b.priceCents) : ""}</td>
      <td className="px-3 py-2 text-right tabular-nums text-stone">{formatPrice(b.costCents)}</td>
      <td className={`px-3 py-2 text-right tabular-nums font-medium ${b.marginPct != null && b.marginPct >= 0.8 ? "text-moss-600" : "text-clay"}`}>{b.marginPct != null ? `${Math.round(b.marginPct * 100)}%` : ""}</td>
      <td className="px-3 py-2 text-right tabular-nums">{b.stock}<span className="block text-[11px] text-stone/70">can pack {b.maxAssemblable}</span></td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-1">
          <input type="number" min={1} max={b.maxAssemblable || undefined} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value)))} className="w-14 rounded border border-sand px-2 py-1 text-xs" />
          <button onClick={() => act(() => assembleBundle(b.id, qty))} disabled={pending || b.maxAssemblable < 1} className="rounded bg-moss px-2 py-1 text-xs font-medium text-cream hover:bg-moss-600 disabled:opacity-50">Pack</button>
        </div>
      </td>
      <td className="px-3 py-2 text-right text-xs">
        <button onClick={onEdit} className="text-forest hover:underline">edit</button>
        <button onClick={() => act(() => setBundleEnabled(b.id, !b.enabled))} disabled={pending} className="ml-2 text-moss hover:underline">{b.enabled ? "disable" : "enable"}</button>
        <button onClick={() => { if (confirm(`Delete bundle "${b.name}"?`)) act(() => deleteBundle(b.id)); }} disabled={pending} className="ml-2 text-clay hover:underline">delete</button>
      </td>
    </tr>
  );
}
