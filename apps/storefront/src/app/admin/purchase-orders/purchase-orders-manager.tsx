"use client";

import { useMemo, useState, useTransition } from "react";
import { formatPrice } from "@/lib/format";
import type { PurchaseOrder, POItem } from "@/lib/purchase-orders";
import { parseTracking } from "@/lib/tracking";
import { createPurchaseOrder, receivePurchaseOrder, setPurchaseOrderStatus, setPurchaseOrderTracking, deletePurchaseOrder, updatePoItem, updateDraftOrder, approveDraft, type POInput } from "./actions";
import { CATEGORY_LABELS, SCHEDULE_F_CATEGORIES, type ScheduleFCategory } from "@/lib/schedule-f";

type Vendor = { id: string; name: string };
type Product = { id: string; name: string };

type LineDraft = {
  key: string;
  productName: string;
  packLabel: string;
  quantity: string;
  seedCount: string;
  unitPrice: string; // dollars
};

const blankLine = (): LineDraft => ({ key: Math.random().toString(36).slice(2), productName: "", packLabel: "", quantity: "1", seedCount: "", unitPrice: "" });

const STATUS_BADGE: Record<PurchaseOrder["status"], string> = {
  draft: "bg-sand text-stone",
  on_order: "bg-ochre/20 text-ink",
  received: "bg-moss/15 text-moss-600",
  cancelled: "bg-clay/15 text-clay",
};
const STATUS_LABEL: Record<PurchaseOrder["status"], string> = { draft: "Draft", on_order: "On order", received: "Received", cancelled: "Cancelled" };

export function PurchaseOrdersManager({ orders, vendors, products }: { orders: PurchaseOrder[]; vendors: Vendor[]; products: Product[] }) {
  const [creating, setCreating] = useState(false);
  const drafts = orders.filter((o) => o.status === "draft");
  const rest = orders.filter((o) => o.status !== "draft");

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-stone">{rest.length} order{rest.length === 1 ? "" : "s"} on file{drafts.length ? ` · ${drafts.length} draft${drafts.length === 1 ? "" : "s"} to review` : ""}</p>
        <button
          onClick={() => setCreating((v) => !v)}
          className="rounded-full bg-forest px-4 py-2 text-sm font-medium text-cream hover:bg-forest/90"
        >
          {creating ? "Close" : "+ New purchase order"}
        </button>
      </div>

      {creating && <CreateForm vendors={vendors} products={products} onDone={() => setCreating(false)} />}

      {drafts.length > 0 && (
        <section className="rounded-xl border border-ochre/50 bg-ochre/10 p-4">
          <h2 className="font-medium text-ink">Receipts to review ({drafts.length})</h2>
          <p className="mt-0.5 text-xs text-stone">Parsed from forwarded receipts. Check the vendor, categories, and seed matches, then approve. Nothing counts toward stock or taxes until you do.</p>
          <div className="mt-3 space-y-3">
            {drafts.map((o) => <DraftCard key={o.id} order={o} products={products} />)}
          </div>
        </section>
      )}

      {rest.length === 0 ? (
        <p className="rounded-xl border border-sand bg-white p-6 text-sm text-stone">
          No purchase orders yet. Log one when you buy seed from a vendor, or forward a receipt to receipts@waylandfarms.com.
        </p>
      ) : (
        <div className="space-y-4">
          {rest.map((o) => <OrderCard key={o.id} order={o} />)}
        </div>
      )}
    </div>
  );
}

function DraftCard({ order, products }: { order: PurchaseOrder; products: Product[] }) {
  const [pending, start] = useTransition();
  const [vendorName, setVendorName] = useState(order.vendorName);
  const [shipping, setShipping] = useState((order.shippingCents / 100).toFixed(2));
  const [tax, setTax] = useState((order.taxCents / 100).toFixed(2));
  const act = (fn: () => Promise<void>) => start(async () => { await fn(); });
  const itemsTotal = order.items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0);
  const grand = itemsTotal + Math.round((parseFloat(shipping) || 0) * 100) + Math.round((parseFloat(tax) || 0) * 100);

  return (
    <div className="rounded-lg border border-sand bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <input value={vendorName} onChange={(e) => setVendorName(e.target.value)}
            onBlur={() => vendorName.trim() && vendorName !== order.vendorName && act(() => updateDraftOrder(order.id, { vendorName }))}
            className="rounded-lg border border-sand px-2 py-1 text-sm font-medium text-forest" />
          {order.reference && <span className="text-xs text-stone">#{order.reference}</span>}
          <span className="rounded-full bg-sand px-2 py-0.5 text-[11px] text-stone">from {order.emailFrom ?? "email"}</span>
        </div>
        <span className="text-sm text-stone">placed {order.placedAt ? new Date(order.placedAt).toLocaleDateString() : "?"} · <strong className="text-ink">{formatPrice(grand)}</strong></span>
      </div>

      <table className="mt-3 w-full text-sm">
        <tbody>
          {order.items.map((it) => (
            <tr key={it.id} className="border-t border-sand/60 align-top">
              <td className="py-1.5 pr-2">
                <div className="text-ink">{it.description}</div>
                <ProductPicker item={it} products={products} onPending={act} />
              </td>
              <td className="py-1.5 pr-2 text-right whitespace-nowrap text-stone">
                {it.quantity > 1 ? `${it.quantity} × ` : ""}{it.packLabel ?? ""}
              </td>
              <td className="py-1.5 pr-2 text-right whitespace-nowrap">{formatPrice(it.unitPriceCents * it.quantity)}</td>
              <td className="py-1.5">
                <CategorySelect item={it} onPending={act} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <label className="flex items-center gap-1 text-stone">Shipping $
          <input inputMode="decimal" value={shipping} onChange={(e) => setShipping(e.target.value)}
            onBlur={() => act(() => updateDraftOrder(order.id, { shippingCents: Math.round((parseFloat(shipping) || 0) * 100) }))}
            className="w-16 rounded border border-sand px-1.5 py-0.5 text-right" /></label>
        <label className="flex items-center gap-1 text-stone">Tax $
          <input inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)}
            onBlur={() => act(() => updateDraftOrder(order.id, { taxCents: Math.round((parseFloat(tax) || 0) * 100) }))}
            className="w-16 rounded border border-sand px-1.5 py-0.5 text-right" /></label>
      </div>

      <p className="mt-3 text-xs text-stone">Is this seed you'll pack into stock, or an expense with nothing to shelve (postage, supplies)?</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <button onClick={() => act(() => approveDraft(order.id, "on_order"))} disabled={pending}
          className="rounded-full bg-forest px-3 py-1.5 text-sm font-medium text-cream hover:bg-forest/90 disabled:opacity-50"
          title="Seed you'll pack into packets. Records the purchase and holds these varieties out of the buy plan; you add packet stock later with Mark received.">
          Approve → seed to stock
        </button>
        <button onClick={() => act(() => approveDraft(order.id, "received"))} disabled={pending}
          className="rounded-full bg-moss px-3 py-1.5 text-sm font-medium text-cream hover:bg-moss/90 disabled:opacity-50"
          title="Postage, supplies, or any cost with no inventory to add. Records it as an expense; there is no stock step.">
          Approve → expense only
        </button>
        <button onClick={() => { if (confirm("Discard this draft?")) act(() => deletePurchaseOrder(order.id)); }} disabled={pending}
          className="rounded-full border border-sand px-3 py-1.5 text-sm text-stone hover:border-clay hover:text-clay disabled:opacity-50">Discard</button>
      </div>
    </div>
  );
}

function CategorySelect({ item, onPending }: { item: POItem; onPending: (fn: () => Promise<void>) => void }) {
  return (
    <select value={item.scheduleFCategory ?? "other"}
      onChange={(e) => onPending(() => updatePoItem(item.id, { scheduleFCategory: e.target.value as ScheduleFCategory }))}
      className="w-full rounded-lg border border-sand px-2 py-1 text-xs">
      {SCHEDULE_F_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
    </select>
  );
}

function ProductPicker({ item, products, onPending }: { item: POItem; products: Product[]; onPending: (fn: () => Promise<void>) => void }) {
  const current = item.productId ? (item.productName ?? "linked") : "";
  const [val, setVal] = useState(current);
  return (
    <div className="mt-0.5 flex items-center gap-1">
      <span className="text-[11px] text-stone">matches:</span>
      <input list={`prod-${item.id}`} value={val} placeholder="(no catalog match)"
        onChange={(e) => setVal(e.target.value)}
        onBlur={() => {
          const p = products.find((x) => x.name.toLowerCase() === val.trim().toLowerCase());
          const next = val.trim() === "" ? null : p?.id;
          if (next !== undefined && next !== item.productId) onPending(() => updatePoItem(item.id, { productId: next }));
        }}
        className="w-56 max-w-full rounded border border-sand px-1.5 py-0.5 text-[11px]" />
      <datalist id={`prod-${item.id}`}>{products.map((p) => <option key={p.id} value={p.name} />)}</datalist>
    </div>
  );
}

function CreateForm({ vendors, products, onDone }: { vendors: Vendor[]; products: Product[]; onDone: () => void }) {
  const [vendorName, setVendorName] = useState("");
  const [reference, setReference] = useState("");
  const [placedAt, setPlacedAt] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([blankLine()]);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const productByName = useMemo(() => new Map(products.map((p) => [p.name.toLowerCase(), p.id])), [products]);
  const total = lines.reduce((s, l) => s + (parseFloat(l.unitPrice) || 0) * (parseInt(l.quantity) || 0), 0);

  const update = (key: string, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const submit = () => {
    setError(null);
    const items = lines
      .filter((l) => l.productName.trim() && (parseInt(l.quantity) || 0) > 0)
      .map((l) => {
        const pid = productByName.get(l.productName.trim().toLowerCase()) ?? null;
        const desc = l.packLabel.trim() ? `${l.productName.trim()} · ${l.packLabel.trim()}` : l.productName.trim();
        return {
          productId: pid,
          description: desc,
          packLabel: l.packLabel.trim() || null,
          quantity: parseInt(l.quantity) || 1,
          seedCount: l.seedCount.trim() ? parseInt(l.seedCount) : null,
          unitPriceCents: Math.round((parseFloat(l.unitPrice) || 0) * 100),
        };
      });
    if (!vendorName.trim()) return setError("Enter a vendor name.");
    if (items.length === 0) return setError("Add at least one line with a product and quantity.");
    const input: POInput = {
      vendorId: vendors.find((v) => v.name.toLowerCase() === vendorName.trim().toLowerCase())?.id ?? null,
      vendorName: vendorName.trim(),
      reference: reference || null,
      placedAt: placedAt || null,
      notes: notes || null,
      items,
    };
    start(async () => {
      try { await createPurchaseOrder(input); onDone(); }
      catch (e) { setError(e instanceof Error ? e.message : "Could not save"); }
    });
  };

  return (
    <div className="rounded-xl border border-moss/40 bg-moss/5 p-5">
      <h2 className="font-medium text-forest">New purchase order</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          <span className="text-stone">Vendor</span>
          <input list="po-vendors" value={vendorName} onChange={(e) => setVendorName(e.target.value)}
            placeholder="True Leaf Market" className="mt-1 w-full rounded-lg border border-sand px-3 py-2" />
          <datalist id="po-vendors">{vendors.map((v) => <option key={v.id} value={v.name} />)}</datalist>
        </label>
        <label className="text-sm">
          <span className="text-stone">Order ref (optional)</span>
          <input value={reference} onChange={(e) => setReference(e.target.value)} className="mt-1 w-full rounded-lg border border-sand px-3 py-2" />
        </label>
        <label className="text-sm">
          <span className="text-stone">Placed on (optional)</span>
          <input type="date" value={placedAt} onChange={(e) => setPlacedAt(e.target.value)} className="mt-1 w-full rounded-lg border border-sand px-3 py-2" />
        </label>
      </div>

      <datalist id="po-products">{products.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      <div className="mt-4 space-y-2">
        <div className="hidden grid-cols-[2fr_1fr_0.6fr_0.9fr_0.9fr_auto] gap-2 px-1 text-xs font-medium uppercase tracking-wide text-stone sm:grid">
          <span>Product</span><span>Pack</span><span>Qty</span><span>Seeds/pack</span><span>$ / pack</span><span />
        </div>
        {lines.map((l) => (
          <div key={l.key} className="grid grid-cols-2 gap-2 rounded-lg border border-sand bg-white p-2 sm:grid-cols-[2fr_1fr_0.6fr_0.9fr_0.9fr_auto] sm:border-0 sm:bg-transparent sm:p-0">
            <input list="po-products" value={l.productName} onChange={(e) => update(l.key, { productName: e.target.value })}
              placeholder="Catalog product" className="rounded-lg border border-sand px-2 py-1.5 text-sm" />
            <input value={l.packLabel} onChange={(e) => update(l.key, { packLabel: e.target.value })}
              placeholder="1 oz" className="rounded-lg border border-sand px-2 py-1.5 text-sm" />
            <input inputMode="numeric" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })}
              className="rounded-lg border border-sand px-2 py-1.5 text-sm" />
            <input inputMode="numeric" value={l.seedCount} onChange={(e) => update(l.key, { seedCount: e.target.value })}
              placeholder="seeds" className="rounded-lg border border-sand px-2 py-1.5 text-sm" />
            <input inputMode="decimal" value={l.unitPrice} onChange={(e) => update(l.key, { unitPrice: e.target.value })}
              placeholder="0.00" className="rounded-lg border border-sand px-2 py-1.5 text-sm" />
            <button onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))}
              className="text-sm text-stone hover:text-clay" title="Remove line">✕</button>
          </div>
        ))}
        <button onClick={() => setLines((ls) => [...ls, blankLine()])} className="text-sm font-medium text-moss-600 hover:text-forest">+ Add line</button>
      </div>

      <label className="mt-3 block text-sm">
        <span className="text-stone">Notes (optional)</span>
        <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="shipping, substitutions, etc." className="mt-1 w-full rounded-lg border border-sand px-3 py-2" />
      </label>

      {error && <p className="mt-3 text-sm text-clay">{error}</p>}
      <div className="mt-4 flex items-center justify-between">
        <span className="text-sm text-stone">Line total <strong className="text-ink">{formatPrice(Math.round(total * 100))}</strong></span>
        <div className="flex gap-2">
          <button onClick={onDone} className="rounded-full border border-sand px-4 py-2 text-sm hover:border-forest">Cancel</button>
          <button onClick={submit} disabled={pending} className="rounded-full bg-forest px-4 py-2 text-sm font-medium text-cream hover:bg-forest/90 disabled:opacity-50">
            {pending ? "Saving…" : "Save order"}
          </button>
        </div>
      </div>
    </div>
  );
}

function OrderCard({ order }: { order: PurchaseOrder }) {
  const [receiving, setReceiving] = useState(false);
  const [pending, start] = useTransition();
  const placed = order.placedAt ? new Date(order.placedAt).toLocaleDateString() : "";

  const act = (fn: () => Promise<void>) => start(async () => { await fn(); });

  return (
    <div className="rounded-xl border border-sand bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-medium text-forest">{order.vendorName}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[order.status]}`}>{STATUS_LABEL[order.status]}</span>
          {order.reference && <span className="text-xs text-stone">#{order.reference}</span>}
        </div>
        <span className="text-sm text-stone">placed {placed} · <strong className="text-ink">{formatPrice(order.totalCents)}</strong></span>
      </div>

      <table className="mt-3 w-full text-sm">
        <tbody>
          {order.items.map((it) => (
            <tr key={it.id} className="border-t border-sand/60">
              <td className="py-1.5">
                <span className="text-ink">{it.description}</span>
                {it.productId == null && <span className="ml-2 rounded-full bg-sand px-2 py-0.5 text-[11px] text-stone">not in catalog</span>}
                {it.receivedAt && it.packetsAdded != null && (
                  <span className="ml-2 text-xs text-moss-600">+{it.packetsAdded} packets stocked</span>
                )}
              </td>
              <td className="py-1.5 text-right text-stone">
                {it.quantity > 1 ? `${it.quantity} × ` : ""}{it.packLabel ?? (it.seedCount ? `${it.seedCount} seeds` : "")}
              </td>
              <td className="py-1.5 pl-4 text-right">{formatPrice(it.unitPriceCents * it.quantity)}</td>
              <td className="py-1.5 pl-4 w-40"><CategorySelect item={it} onPending={act} /></td>
            </tr>
          ))}
        </tbody>
      </table>

      {(order.shippingCents > 0 || order.taxCents > 0) && (
        <p className="mt-2 text-xs text-stone">+ {formatPrice(order.shippingCents)} shipping{order.taxCents > 0 ? ` · ${formatPrice(order.taxCents)} tax` : ""} · total <strong className="text-ink">{formatPrice(order.totalCents + order.shippingCents + order.taxCents)}</strong></p>
      )}
      {order.notes && <p className="mt-2 text-xs text-stone">{order.notes}</p>}
      {(order.status === "on_order" || order.status === "received") && <TrackingEditor order={order} />}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {order.status === "on_order" && (
          <>
            <button onClick={() => setReceiving((v) => !v)} className="rounded-full bg-moss px-3 py-1.5 text-sm font-medium text-cream hover:bg-moss/90">
              {receiving ? "Close" : "Mark received"}
            </button>
            <button onClick={() => act(() => setPurchaseOrderStatus(order.id, "cancelled"))} disabled={pending} className="rounded-full border border-sand px-3 py-1.5 text-sm hover:border-clay disabled:opacity-50">Cancel</button>
          </>
        )}
        {order.status !== "on_order" && (
          <button onClick={() => act(() => setPurchaseOrderStatus(order.id, "on_order"))} disabled={pending} className="rounded-full border border-sand px-3 py-1.5 text-sm hover:border-forest disabled:opacity-50">Reopen</button>
        )}
        <button onClick={() => { if (confirm("Delete this purchase order?")) act(() => deletePurchaseOrder(order.id)); }} disabled={pending} className="rounded-full border border-sand px-3 py-1.5 text-sm text-stone hover:border-clay hover:text-clay disabled:opacity-50">Delete</button>
      </div>

      {receiving && order.status === "on_order" && <ReceivePanel order={order} onDone={() => setReceiving(false)} />}
    </div>
  );
}

function TrackingEditor({ order }: { order: PurchaseOrder }) {
  const [value, setValue] = useState(order.trackingNumber ?? "");
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const dirty = value.trim() !== (order.trackingNumber ?? "");
  const save = () => start(async () => { await setPurchaseOrderTracking(order.id, value); setSaved(true); setTimeout(() => setSaved(false), 1500); });
  const parcels = parseTracking(order.trackingNumber);
  return (
    <div className="mt-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-stone">Tracking</span>
        <input value={value} onChange={(e) => { setValue(e.target.value); setSaved(false); }} placeholder="carrier tracking number(s), comma-separated"
          className="min-w-[14rem] flex-1 rounded border border-sand px-2 py-1 text-sm text-ink" />
        <button onClick={save} disabled={pending || !dirty}
          className="rounded-full border border-sand px-3 py-1 font-medium text-forest hover:border-forest disabled:opacity-40">
          {pending ? "Saving…" : saved ? "Saved ✓" : "Save"}
        </button>
      </div>
      {parcels.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-2">
          {parcels.map((p) => (
            <a key={p.number} href={p.url} target="_blank" rel="noopener noreferrer"
              className="rounded-full border border-moss/40 bg-moss/5 px-2 py-0.5 text-moss-600 hover:bg-moss hover:text-cream">
              {p.carrier}: {p.number} ↗
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function ReceivePanel({ order, onDone }: { order: PurchaseOrder; onDone: () => void }) {
  const receivable = order.items.filter((it) => it.productId && it.variants.length > 0);
  type Row = { variantId: string; packets: string; seedsPerPacket: string; germPct: string; germDate: string; lot: string; vendorSku: string };
  const [rows, setRows] = useState<Record<string, Row>>(() => {
    const init: Record<string, Row> = {};
    for (const it of receivable) {
      const v = it.variants[0]!;
      init[it.id] = { variantId: v.id, packets: String(suggestPackets(it, v.seedCount)), seedsPerPacket: v.seedCount ? String(v.seedCount) : "", germPct: "", germDate: "", lot: "", vendorSku: "" };
    }
    return init;
  });
  const [pending, start] = useTransition();

  const submit = () => {
    const receipts = Object.entries(rows)
      .map(([itemId, r]) => ({
        itemId, variantId: r.variantId, packets: parseInt(r.packets) || 0,
        seedsPerPacket: r.seedsPerPacket ? parseInt(r.seedsPerPacket) : null,
        germPct: r.germPct ? parseInt(r.germPct) : null,
        germDate: r.germDate || null,
        lot: r.lot.trim() || null,
        vendorSku: r.vendorSku.trim() || null,
      }))
      .filter((r) => r.variantId && r.packets > 0);
    start(async () => { await receivePurchaseOrder(order.id, receipts); onDone(); });
  };

  return (
    <div className="mt-3 rounded-lg border border-moss/40 bg-moss/5 p-3">
      <p className="text-xs text-stone">Choose which packet size each line becomes, and how many packets it yields. Stock is added to that variant.</p>
      {receivable.length === 0 && <p className="mt-2 text-sm text-stone">No catalog variants to receive into. Items without a linked product are informational only.</p>}
      <div className="mt-2 space-y-2">
        {receivable.map((it) => {
          const row = rows[it.id]!;
          const variant = it.variants.find((v) => v.id === row.variantId);
          const set = (patch: Partial<Row>) => setRows((s) => ({ ...s, [it.id]: { ...s[it.id]!, ...patch } }));
          return (
            <div key={it.id} className="rounded-lg border border-sand bg-white p-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1.4fr_0.8fr] sm:items-center">
                <span className="text-sm text-ink">{it.description}<span className="ml-1 text-xs text-stone">({(it.seedCount ?? 0) * it.quantity || "?"} seeds in)</span></span>
                <select value={row.variantId}
                  onChange={(e) => { const v = it.variants.find((x) => x.id === e.target.value); set({ variantId: e.target.value, packets: String(suggestPackets(it, v?.seedCount ?? null)), seedsPerPacket: v?.seedCount ? String(v.seedCount) : row.seedsPerPacket }); }}
                  className="rounded-lg border border-sand px-2 py-1.5 text-sm">
                  {it.variants.map((v) => <option key={v.id} value={v.id}>{v.name}{v.seedCount ? ` · ${v.seedCount} seeds` : ""} (stock {v.stock})</option>)}
                </select>
                <label className="flex items-center gap-1 text-sm">
                  <input inputMode="numeric" value={row.packets} onChange={(e) => set({ packets: e.target.value })}
                    className="w-20 rounded-lg border border-sand px-2 py-1.5 text-sm" />
                  <span className="text-xs text-stone">packets{variant ? ` → ${variant.stock + (parseInt(row.packets) || 0)}` : ""}</span>
                </label>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                <label className="text-xs text-stone">Seeds/packet
                  <input inputMode="numeric" value={row.seedsPerPacket} onChange={(e) => set({ seedsPerPacket: e.target.value })} className="mt-0.5 w-full rounded border border-sand px-2 py-1 text-sm text-ink" />
                </label>
                <label className="text-xs text-stone">Germ %
                  <input inputMode="numeric" value={row.germPct} onChange={(e) => set({ germPct: e.target.value })} placeholder="e.g. 90" className="mt-0.5 w-full rounded border border-sand px-2 py-1 text-sm text-ink" />
                </label>
                <label className="text-xs text-stone">Germ test date
                  <input type="date" value={row.germDate} onChange={(e) => set({ germDate: e.target.value })} className="mt-0.5 w-full rounded border border-sand px-2 py-1 text-sm text-ink" />
                </label>
                <label className="text-xs text-stone">Lot #
                  <input value={row.lot} onChange={(e) => set({ lot: e.target.value })} className="mt-0.5 w-full rounded border border-sand px-2 py-1 text-sm text-ink" />
                </label>
                <label className="text-xs text-stone">Supplier SKU
                  <input value={row.vendorSku} onChange={(e) => set({ vendorSku: e.target.value })} className="mt-0.5 w-full rounded border border-sand px-2 py-1 text-sm text-ink" />
                </label>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button onClick={onDone} className="rounded-full border border-sand px-3 py-1.5 text-sm hover:border-forest">Cancel</button>
        <button onClick={submit} disabled={pending} className="rounded-full bg-moss px-4 py-1.5 text-sm font-medium text-cream hover:bg-moss/90 disabled:opacity-50">
          {pending ? "Receiving…" : "Receive & add stock"}
        </button>
      </div>
    </div>
  );
}

// Seeds coming in ÷ seeds per packet, floored. Falls back to the pack quantity when
// we can't size it (no seed counts), so there is always a sensible default.
function suggestPackets(it: POItem, variantSeedCount: number | null): number {
  const seedsIn = (it.seedCount ?? 0) * it.quantity;
  if (seedsIn > 0 && variantSeedCount && variantSeedCount > 0) return Math.max(1, Math.floor(seedsIn / variantSeedCount));
  return it.quantity;
}
