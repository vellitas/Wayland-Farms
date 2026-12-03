"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { OfferingRow } from "@/lib/sourcing";
import { normalizeSeedCount, costPer1000Cents, parsePack, PACKET_MAX_SEEDS } from "@/lib/sourcing-math";
import { formatPrice } from "@/lib/format";
import type { ProposalRow } from "@/lib/sourcing";
import { addVendorOffering, deleteVendorOffering, setOfferingStock, linkOffering, importOfferingsDraft, addVendorOfferingsBatch, acceptOfferingProposal, dismissOfferingProposal, createVendor, promoteOfferingToCatalog, type OfferingInput, type VendorInput } from "../actions";

type Vendor = { id: string; name: string; sellsByWeight: boolean; freeShipThresholdCents: number | null; notes: string | null };
type Product = { id: string; name: string };

const input = "w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss";
const lbl = "block text-xs font-medium uppercase tracking-wide text-stone mb-1";

const EMPTY: OfferingInput = {
  vendorId: "", productId: "", variety: "", crop: "pepper", url: "", packLabel: "", seedCount: "", weightGrams: "",
  seedsPerGram: "", price: "", untreated: true, organic: false, inStock: true,
};

/** Datalist-backed catalog picker. A single shared <datalist id="wf-products"> is
 *  rendered once by the manager; these inputs reference it by id. */
function ProductPicker({ products, value, onChange, className }: { products: Product[]; value: string; onChange: (id: string) => void; className?: string }) {
  const name = products.find((p) => p.id === value)?.name ?? "";
  return (
    <input
      list="wf-products"
      defaultValue={name}
      placeholder="link to a product…"
      onChange={(e) => onChange(products.find((p) => p.name === e.target.value)?.id ?? "")}
      className={className ?? input}
    />
  );
}

export function SourcingManager({ vendors, products, offerings, proposals }: { vendors: Vendor[]; products: Product[]; offerings: OfferingRow[]; proposals: ProposalRow[] }) {
  const router = useRouter();
  const [form, setForm] = useState<OfferingInput>({ ...EMPTY, vendorId: vendors[0]?.id ?? "" });
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof OfferingInput>(k: K, v: OfferingInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const working = pending || busy !== null;

  // --- AI import ---
  const [impVendor, setImpVendor] = useState(vendors[0]?.id ?? "");
  const [impCrop, setImpCrop] = useState("pepper");
  const [impSources, setImpSources] = useState("");
  const [drafts, setDrafts] = useState<OfferingInput[] | null>(null);
  const [impNotes, setImpNotes] = useState<string[]>([]);

  const runImport = () =>
    start(async () => {
      setErr(null); setBusy("import"); setDrafts(null); setImpNotes([]);
      try {
        const { drafts, notes } = await importOfferingsDraft(impVendor, impCrop, impSources);
        setDrafts(drafts);
        setImpNotes(notes.concat(drafts.length === 0 ? ["No offerings found in that content."] : []));
      } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
    });

  const setDraft = (i: number, patch: Partial<OfferingInput>) =>
    setDrafts((d) => (d ? d.map((row, j) => (j === i ? { ...row, ...patch } : row)) : d));

  const addDrafts = () =>
    start(async () => {
      if (!drafts) return;
      setErr(null); setBusy("adddrafts");
      try {
        const res = await addVendorOfferingsBatch(drafts);
        setDrafts(null); setImpSources("");
        setImpNotes([`Added ${res.added} offering${res.added === 1 ? "" : "s"}.`]);
      } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
    });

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

  const [resetKey, setResetKey] = useState(0);
  const add = () =>
    start(async () => {
      setErr(null);
      if (!form.vendorId) { setErr("Pick a vendor."); return; }
      if (!form.variety.trim()) { setErr("Enter a variety (for example, Jalapeno)."); return; }
      if (!(parseFloat(form.price) > 0)) { setErr("Enter a price."); return; }
      setBusy("add");
      try {
        const res = await addVendorOffering(form);
        if (!res.ok) { setErr(res.error ?? "Could not add the offering."); return; }
        setForm((f) => ({ ...EMPTY, vendorId: f.vendorId, crop: f.crop }));
        setResetKey((k) => k + 1);
      } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
    });

  const toggleStock = (o: OfferingRow) =>
    start(async () => { setBusy(o.id); try { await setOfferingStock(o.id, !o.inStock); } finally { setBusy(null); } });

  const link = (o: OfferingRow, productId: string) =>
    start(async () => { setBusy(o.id); try { await linkOffering(o.id, productId); } finally { setBusy(null); } });

  // --- add vendor ---
  const VENDOR_EMPTY: VendorInput = { name: "", url: "", freeShip: "", preferenceRank: "", notes: "" };
  const [showVendor, setShowVendor] = useState(false);
  const [vendorForm, setVendorForm] = useState<VendorInput>(VENDOR_EMPTY);
  const setV = <K extends keyof VendorInput>(k: K, v: string) => setVendorForm((f) => ({ ...f, [k]: v }));
  const addVendor = () =>
    start(async () => {
      setErr(null);
      if (!vendorForm.name.trim()) { setErr("Enter a vendor name."); return; }
      setBusy("vendor");
      try {
        const res = await createVendor(vendorForm);
        if (!res.ok) { setErr(res.error ?? "Could not add the vendor."); return; }
        setVendorForm(VENDOR_EMPTY); setShowVendor(false);
      } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
    });

  const promote = (offeringId: string) =>
    start(async () => {
      setErr(null); setBusy(offeringId);
      try {
        const res = await promoteOfferingToCatalog(offeringId);
        if (!res.ok) { setErr(res.error ?? "Could not add to stock."); return; }
        router.push(`/admin/products/${res.productId}/edit`);
      } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
    });

  const acceptProposal = (p: ProposalRow) =>
    start(async () => { setBusy(p.id); try { await acceptOfferingProposal(p.id); } finally { setBusy(null); } });
  const dismissProposal = (p: ProposalRow) =>
    start(async () => { setBusy(p.id); try { await dismissOfferingProposal(p.id); } finally { setBusy(null); } });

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
        const linkedRow = rows.find((r) => r.productId);
        return {
          variety: rows[0]!.variety,
          canonicalVariety: rows[0]!.canonicalVariety,
          rows: rows.slice().sort((a, b) => (a.costPer1000Cents ?? Infinity) - (b.costPer1000Cents ?? Infinity)),
          bestId: eligible[0]?.id,
          firstId: rows[0]!.id,
          linked: Boolean(linkedRow),
          productId: linkedRow?.productId ?? null,
          productName: linkedRow?.productName ?? null,
        };
      })
      .sort((a, b) => a.canonicalVariety.localeCompare(b.canonicalVariety));
  }, [offerings]);

  return (
    <div className="space-y-8">
      {/* Shared catalog options for every ProductPicker on the page. */}
      <datalist id="wf-products">
        {products.map((p) => <option key={p.id} value={p.name} />)}
      </datalist>

      {/* Vendors: add a new source */}
      <section className="rounded-xl border border-sand bg-white p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-medium text-forest">Vendors ({vendors.length})</h2>
          <button onClick={() => setShowVendor((s) => !s)} className="text-sm font-medium text-moss-600 hover:underline">
            {showVendor ? "Cancel" : "+ Add a vendor"}
          </button>
        </div>
        {showVendor && (
          <div className="mt-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="lg:col-span-2">
                <label className={lbl}>Name</label>
                <input value={vendorForm.name} onChange={(e) => setV("name", e.target.value)} placeholder="e.g. Fedco Seeds" className={input} />
              </div>
              <div>
                <label className={lbl}>Free-ship over ($)</label>
                <input type="number" value={vendorForm.freeShip} onChange={(e) => setV("freeShip", e.target.value)} placeholder="optional" className={input} />
              </div>
              <div>
                <label className={lbl}>Preference rank</label>
                <input type="number" value={vendorForm.preferenceRank} onChange={(e) => setV("preferenceRank", e.target.value)} placeholder="100 (lower = preferred)" className={input} />
              </div>
              <div className="lg:col-span-3">
                <label className={lbl}>Website URL</label>
                <input value={vendorForm.url} onChange={(e) => setV("url", e.target.value)} placeholder="https://" className={input} />
              </div>
              <div className="lg:col-span-1">
                <label className={lbl}>Notes</label>
                <input value={vendorForm.notes} onChange={(e) => setV("notes", e.target.value)} placeholder="optional" className={input} />
              </div>
            </div>
            <button onClick={addVendor} disabled={working} className="rounded-full bg-moss px-5 py-2 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
              {busy === "vendor" ? "Adding…" : "Add vendor"}
            </button>
          </div>
        )}
      </section>

      {/* Monthly refresh: proposed updates to review */}
      {proposals.length > 0 && (
        <section className="rounded-xl border border-ochre/40 bg-ochre/10 p-5">
          <h2 className="font-medium text-forest">Proposed updates ({proposals.length})</h2>
          <p className="mt-1 text-sm text-stone">From the monthly refresh. Accept to apply the new price or stock, or dismiss to keep what you have.</p>
          <div className="mt-3 space-y-2">
            {proposals.map((p) => {
              const hasChange = p.proposedPriceCents != null || p.proposedInStock != null;
              return (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sand bg-white px-4 py-2.5 text-sm">
                  <div className="min-w-0">
                    <span className="font-medium text-forest">{p.variety}</span>
                    <span className="ml-2 text-xs text-stone">{p.vendorName}{p.packLabel ? ` · ${p.packLabel}` : ""}</span>
                    <p className="text-xs text-stone">
                      {p.checkNote}
                      {p.proposedPriceCents != null && <> · now {formatPrice(p.priceCents)} → <strong className="text-ink">{formatPrice(p.proposedPriceCents)}</strong></>}
                      {p.proposedInStock != null && <> · {p.proposedInStock ? "mark in stock" : "mark out of stock"}</>}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {hasChange && <button onClick={() => acceptProposal(p)} disabled={working} className="rounded-full bg-moss px-4 py-1 text-xs font-medium text-cream hover:bg-moss-600 disabled:opacity-50">{busy === p.id ? "…" : "Accept"}</button>}
                    <button onClick={() => dismissProposal(p)} disabled={working} className="text-xs text-stone hover:text-ink disabled:opacity-50">{hasChange ? "Dismiss" : "Mark reviewed"}</button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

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
          <div>
            <label className={lbl}>Variety</label>
            <input value={form.variety} onChange={(e) => set("variety", e.target.value)} placeholder="e.g. Aji Marchant" className={input} />
          </div>
          <div>
            <label className={lbl}>Crop</label>
            <input value={form.crop} onChange={(e) => set("crop", e.target.value)} placeholder="pepper" className={input} />
          </div>
          <div>
            <label className={lbl}>Links to product</label>
            <ProductPicker key={resetKey} products={products} value={form.productId} onChange={(id) => set("productId", id)} />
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

      {/* AI import from a vendor page */}
      <section className="rounded-xl border border-sand bg-white p-5">
        <h2 className="font-medium text-forest">Import from a vendor page</h2>
        <p className="mt-1 text-sm text-stone">
          Paste a vendor product or category page (or a price list), or put a URL on its own line and
          we will fetch it. Claude pulls out every size and price; you review and add. Facts only, it
          never invents a price or count.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div>
            <label className={lbl}>Vendor</label>
            <select value={impVendor} onChange={(e) => setImpVendor(e.target.value)} className={input}>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          <div>
            <label className={lbl}>Likely crop</label>
            <input value={impCrop} onChange={(e) => setImpCrop(e.target.value)} placeholder="pepper" className={input} />
          </div>
        </div>
        <div className="mt-3">
          <label className={lbl}>Page content or URL(s)</label>
          <textarea value={impSources} onChange={(e) => setImpSources(e.target.value)} rows={6} placeholder={"https://vendor.com/product...\n\n...or paste the page / price-list text here"} className={`${input} font-mono text-xs`} />
        </div>
        <div className="mt-3 flex items-center gap-4">
          <button onClick={runImport} disabled={working || !impSources.trim()} className="rounded-full bg-moss px-6 py-2 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
            {busy === "import" ? "Reading…" : "Extract offerings"}
          </button>
          {impNotes.map((n, i) => <span key={i} className="text-sm text-stone">{n}</span>)}
        </div>

        {drafts && drafts.length > 0 && (
          <div className="mt-5 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-forest">{drafts.length} extracted, review and edit, then add</p>
              <button onClick={addDrafts} disabled={working} className="rounded-full border border-moss px-5 py-1.5 text-sm font-medium text-moss-600 transition hover:bg-moss hover:text-cream disabled:opacity-50">
                {busy === "adddrafts" ? "Adding…" : `Add all ${drafts.length}`}
              </button>
            </div>
            <div className="overflow-hidden rounded-lg border border-sand">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-sand text-left text-xs uppercase tracking-wide text-stone">
                    <th className="px-3 py-2">Variety</th>
                    <th className="px-2 py-2">Catalog</th>
                    <th className="px-2 py-2">Pack</th>
                    <th className="px-2 py-2 text-right">Price</th>
                    <th className="px-2 py-2 text-right">≈ $/1,000</th>
                    <th className="px-2 py-2">Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {drafts.map((d, i) => {
                    const priceCents = Math.round((parseFloat(d.price) || 0) * 100);
                    let seeds = d.seedCount.trim() ? parseInt(d.seedCount, 10) : null;
                    let g = d.weightGrams.trim() ? parseFloat(d.weightGrams) : null;
                    if (!seeds && !g && d.packLabel.trim()) { const p = parsePack(d.packLabel); seeds = p.seedCount ?? null; g = p.weightGrams ?? null; }
                    const s = normalizeSeedCount({ seedCount: seeds, weightGrams: g, seedsPerGram: d.seedsPerGram.trim() ? parseFloat(d.seedsPerGram) : null, crop: d.crop });
                    const per = priceCents > 0 ? costPer1000Cents(priceCents, s) : null;
                    return (
                      <tr key={i} className="border-b border-sand/60 last:border-0">
                        <td className="px-3 py-1.5"><input value={d.variety} onChange={(e) => setDraft(i, { variety: e.target.value })} className="w-full rounded border border-sand px-2 py-1 text-xs" /></td>
                        <td className="px-2 py-1.5"><ProductPicker products={products} value={d.productId} onChange={(id) => setDraft(i, { productId: id })} className="w-36 rounded border border-sand px-2 py-1 text-xs" /></td>
                        <td className="px-2 py-1.5"><input value={d.packLabel} onChange={(e) => setDraft(i, { packLabel: e.target.value })} className="w-24 rounded border border-sand px-2 py-1 text-xs" /></td>
                        <td className="px-2 py-1.5 text-right"><input value={d.price} onChange={(e) => setDraft(i, { price: e.target.value })} className="w-16 rounded border border-sand px-2 py-1 text-right text-xs" /></td>
                        <td className="px-2 py-1.5 text-right font-medium">{per != null ? formatPrice(per) : "—"}</td>
                        <td className="px-2 py-1.5">
                          <span className="flex flex-wrap gap-1">
                            {s != null && s <= PACKET_MAX_SEEDS && <Flag c="bg-ochre/20 text-ink">Packet</Flag>}
                            {!d.untreated && <Flag c="bg-clay/10 text-clay">Treated</Flag>}
                            {d.organic && <Flag c="bg-sage/20 text-forest">Organic</Flag>}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-stone">Rows without a price are skipped on add. Edit anything above before adding.</p>
          </div>
        )}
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
                <div className="flex items-center justify-between gap-3 border-b border-sand bg-cream/40 px-4 py-2 text-sm">
                  <span className="font-medium text-forest" title={`vendor name: ${g.variety}`}>{g.canonicalVariety}</span>
                  {g.linked ? (
                    <a href={`/admin/products/${g.productId}/edit`} className="text-xs text-moss-600 hover:underline">In stock: {g.productName} ↗</a>
                  ) : (
                    <button onClick={() => promote(g.firstId)} disabled={working} className="rounded-full bg-moss px-3 py-1 text-xs font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
                      {busy === g.firstId ? "Adding…" : "Add to Wayland stock"}
                    </button>
                  )}
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-sand text-left text-xs uppercase tracking-wide text-stone">
                      <th className="px-4 py-2">Vendor</th>
                      <th className="px-2 py-2">Catalog</th>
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
                        <td className="px-2 py-2">
                          {o.productName ? (
                            <span className="text-xs text-forest">{o.productName}</span>
                          ) : (
                            <ProductPicker products={products} value={o.productId ?? ""} onChange={(id) => { if (id) link(o, id); }} className="w-36 rounded border border-sand px-2 py-1 text-xs" />
                          )}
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
