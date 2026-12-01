"use client";

import { useMemo, useState, useTransition } from "react";
import type { OfferingRow } from "@/lib/sourcing";
import { normalizeSeedCount, costPer1000Cents, parsePack, PACKET_MAX_SEEDS } from "@/lib/sourcing-math";
import { formatPrice } from "@/lib/format";
import { addVendorOffering, deleteVendorOffering, setOfferingStock, type OfferingInput } from "../actions";

type Vendor = { id: string; name: string; sellsByWeight: boolean; freeShipThresholdCents: number | null; notes: string | null };

const input = "w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss";
const lbl = "block text-xs font-medium uppercase tracking-wide text-stone mb-1";

const EMPTY: OfferingInput = {
  vendorId: "", variety: "", crop: "pepper", url: "", packLabel: "", seedCount: "", weightGrams: "",
  seedsPerGram: "", price: "", untreated: true, organic: false, inStock: true,
};

export function SourcingManager({ vendors, offerings }: { vendors: Vendor[]; offerings: OfferingRow[] }) {
  const [form, setForm] = useState<OfferingInput>({ ...EMPTY, vendorId: vendors[0]?.id ?? "" });
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof OfferingInput>(k: K, v: OfferingInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const working = pending || busy !== null;

  // Live normalization preview from the current form.
  const preview = useMemo(() => {
    const priceCents = Math.round((parseFloat(form.price) || 0) * 100);
    let seedCount = form.seedCount.trim() ? parseInt(form.seedCount, 10) : null;
    let weightGrams = form.weightGrams.trim() ? parseFloat(form.weightGrams) : null;
    if (!seedCount && !weightGrams && form.packLabel.trim()) {
      const p = parsePack(form.packLabel);
      seedCount = p.seedCount ?? null;
      weightGrams = p.weightGrams ?? null;
    }
    const seeds = normalizeSeedCount({
      seedCount, weightGrams,
      seedsPerGram: form.seedsPerGram.trim() ? parseFloat(form.seedsPerGram) : null,
      crop: form.crop,
    });
    return { seeds, per1000: priceCents > 0 ? costPer1000Cents(priceCents, seeds) : null };
  }, [form]);

  const add = () =>
    start(async () => {
      setErr(null); setBusy("add");
      try {
        await addVendorOffering(form);
        setForm((f) => ({ ...EMPTY, vendorId: f.vendorId, crop: f.crop }));
      } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
    });

  const toggleStock = (o: OfferingRow) =>
    start(async () => { setBusy(o.id); try { await setOfferingStock(o.id, !o.inStock); } finally { setBusy(null); } });

  const remove = (o: OfferingRow) =>
    start(async () => {
      if (!confirm(`Delete this ${o.vendorName} offering for ${o.variety}?`)) return;
      setBusy(o.id); try { await deleteVendorOffering(o.id); } finally { setBusy(null); }
    });

  // Group offerings by variety; mark the cheapest qualifying (bulk, untreated, in-stock) in each group.
  const groups = useMemo(() => {
    const byVariety = new Map<string, OfferingRow[]>();
    for (const o of offerings) {
      const k = o.variety.toLowerCase();
      const arr = byVariety.get(k);
      if (arr) arr.push(o);
      else byVariety.set(k, [o]);
    }
    return [...byVariety.values()]
      .filter((rows) => rows.length > 0)
      .map((rows) => {
        const eligible = rows
          .filter((r) => r.costPer1000Cents != null && !r.isPacket && r.untreated && r.inStock)
          .sort((a, b) => (a.costPer1000Cents ?? 0) - (b.costPer1000Cents ?? 0) || a.preferenceRank - b.preferenceRank);
        return {
          variety: rows[0]!.variety,
          rows: rows.slice().sort((a, b) => (a.costPer1000Cents ?? Infinity) - (b.costPer1000Cents ?? Infinity)),
          bestId: eligible[0]?.id,
        };
      })
      .sort((a, b) => a.variety.localeCompare(b.variety));
  }, [offerings]);

  return (
    <div className="space-y-8">
      {/* Add offering */}
      <section className="rounded-xl border border-moss/30 bg-parchment p-5">
        <h2 className="font-medium text-forest">Add an offering</h2>
        <p className="mt-1 text-sm text-stone">Enter the pack as the vendor lists it (e.g. &ldquo;1/2 oz&rdquo; or &ldquo;100 seeds&rdquo;), or type a direct seed count or weight. It normalizes live.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className={lbl}>Vendor</label>
            <select value={form.vendorId} onChange={(e) => set("vendorId", e.target.value)} className={input}>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          <div className="lg:col-span-2">
            <label className={lbl}>Variety</label>
            <input value={form.variety} onChange={(e) => set("variety", e.target.value)} placeholder="e.g. Aji Marchant" className={input} />
          </div>
          <div>
            <label className={lbl}>Crop</label>
            <input value={form.crop} onChange={(e) => set("crop", e.target.value)} placeholder="pepper" className={input} />
          </div>
          <div>
            <label className={lbl}>Pack label</label>
            <input value={form.packLabel} onChange={(e) => set("packLabel", e.target.value)} placeholder="1/2 oz" className={input} />
          </div>
          <div>
            <label className={lbl}>or Seed count</label>
            <input type="number" value={form.seedCount} onChange={(e) => set("seedCount", e.target.value)} placeholder="1000" className={input} />
          </div>
          <div>
            <label className={lbl}>or Weight (g)</label>
            <input type="number" value={form.weightGrams} onChange={(e) => set("weightGrams", e.target.value)} className={input} />
          </div>
          <div>
            <label className={lbl}>Seeds/g override</label>
            <input type="number" value={form.seedsPerGram} onChange={(e) => set("seedsPerGram", e.target.value)} placeholder="auto by crop" className={input} />
          </div>
          <div>
            <label className={lbl}>Price ($)</label>
            <input type="number" step="0.01" value={form.price} onChange={(e) => set("price", e.target.value)} className={input} />
          </div>
          <div className="lg:col-span-3">
            <label className={lbl}>Listing URL</label>
            <input value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="https://" className={input} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-5 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.untreated} onChange={(e) => set("untreated", e.target.checked)} className="accent-moss" /> Untreated</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.organic} onChange={(e) => set("organic", e.target.checked)} className="accent-moss" /> Organic</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.inStock} onChange={(e) => set("inStock", e.target.checked)} className="accent-moss" /> In stock</label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <button onClick={add} disabled={working} className="rounded-full bg-moss px-6 py-2 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
            {busy === "add" ? "Adding…" : "Add offering"}
          </button>
          <span className="text-sm text-stone">
            {preview.seeds ? <>≈ <strong className="text-ink">{preview.seeds.toLocaleString()}</strong> seeds</> : "enter a pack, count, or weight"}
            {preview.per1000 != null && <> · <strong className="text-moss-600">{formatPrice(preview.per1000)}</strong> / 1,000 seeds</>}
            {preview.seeds != null && preview.seeds <= PACKET_MAX_SEEDS && <span className="ml-2 rounded-full bg-ochre/20 px-2 py-0.5 text-xs text-ink">packet, not bulk</span>}
          </span>
          {err && <span className="text-sm text-clay">{err}</span>}
        </div>
      </section>

      {/* Offerings grouped by variety */}
      <section>
        <h2 className="mb-3 font-medium text-forest">Offerings by variety</h2>
        {groups.length === 0 ? (
          <p className="text-sm text-stone">No offerings yet. Add one above to start building the sourcing catalog.</p>
        ) : (
          <div className="space-y-5">
            {groups.map((g) => (
              <div key={g.variety} className="overflow-hidden rounded-xl border border-sand bg-white">
                <div className="border-b border-sand bg-cream/40 px-4 py-2 text-sm font-medium text-forest">{g.variety}</div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-sand text-left text-xs uppercase tracking-wide text-stone">
                      <th className="px-4 py-2">Vendor</th>
                      <th className="px-2 py-2">Pack</th>
                      <th className="px-2 py-2 text-right">Seeds</th>
                      <th className="px-2 py-2 text-right">Price</th>
                      <th className="px-2 py-2 text-right">$/1,000</th>
                      <th className="px-2 py-2">Flags</th>
                      <th className="px-4 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.map((o) => (
                      <tr key={o.id} className={`border-b border-sand/60 last:border-0 ${o.id === g.bestId ? "bg-moss/5" : ""}`}>
                        <td className="px-4 py-2">
                          {o.url ? <a href={o.url} target="_blank" rel="noreferrer" className="text-moss hover:underline">{o.vendorName} ↗</a> : o.vendorName}
                        </td>
                        <td className="px-2 py-2 text-stone">{o.packLabel ?? "—"}</td>
                        <td className="px-2 py-2 text-right">{o.seedCount?.toLocaleString() ?? "—"}</td>
                        <td className="px-2 py-2 text-right">{formatPrice(o.priceCents)}</td>
                        <td className="px-2 py-2 text-right font-medium text-ink">{o.costPer1000Cents != null ? formatPrice(o.costPer1000Cents) : "—"}</td>
                        <td className="px-2 py-2">
                          <span className="flex flex-wrap gap-1">
                            {o.id === g.bestId && <Flag c="bg-moss/15 text-moss-600">Best</Flag>}
                            {o.isPacket && <Flag c="bg-ochre/20 text-ink">Packet</Flag>}
                            {!o.untreated && <Flag c="bg-clay/10 text-clay">Treated</Flag>}
                            {o.organic && <Flag c="bg-sage/20 text-forest">Organic</Flag>}
                            {!o.inStock && <Flag c="bg-sand text-stone">Out</Flag>}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-right">
                          <span className="flex justify-end gap-3">
                            <button onClick={() => toggleStock(o)} disabled={working} className="text-xs text-ink hover:text-moss disabled:opacity-50">{o.inStock ? "Mark out" : "Mark in"}</button>
                            <button onClick={() => remove(o)} disabled={working} className="text-xs text-clay hover:underline disabled:opacity-50">Delete</button>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function Flag({ c, children }: { c: string; children: React.ReactNode }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${c}`}>{children}</span>;
}
