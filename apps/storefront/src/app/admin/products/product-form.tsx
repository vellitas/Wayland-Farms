"use client";

import Image from "next/image";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SUPPLIERS } from "@/lib/suppliers";
import { computeMargin } from "@/lib/economics";
import { formatPrice } from "@/lib/format";
import { createProduct, updateProduct, uploadProductImage, enrichProduct, type ProductInput } from "../actions";

const SUN: [string, string][] = [
  ["", "-"],
  ["full_sun", "Full sun"],
  ["part_sun", "Part sun"],
  ["part_shade", "Part shade"],
  ["full_shade", "Full shade"],
];

const input = "w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss";
const lbl = "block text-xs font-medium uppercase tracking-wide text-stone mb-1";

// Module-scoped so its identity is stable across renders. (Defining it inside
// ProductForm made React remount the input on every keystroke, dropping focus.)
function Field({
  label,
  type = "text",
  value,
  onChange,
}: {
  label: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <label className={lbl}>{label}</label>
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)} className={input} />
    </div>
  );
}

export function ProductForm({ productId, initial }: { productId?: string; initial: ProductInput }) {
  const router = useRouter();
  const [form, setForm] = useState<ProductInput>(initial);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichNotes, setEnrichNotes] = useState<string[]>([]);

  const set = <K extends keyof ProductInput>(k: K, v: ProductInput[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setSaved(false);
  };

  const uploadFile = (file: File) =>
    start(async () => {
      setErr(null);
      setUploading(true);
      try {
        const fd = new FormData();
        fd.append("file", file);
        const { url } = await uploadProductImage(fd);
        set("imageUrl", url);
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setUploading(false);
      }
    });

  // Enrich: pull facts from the description (and reliable species knowledge),
  // filling only blank fields so it never clobbers what you already entered.
  const enrich = () =>
    start(async () => {
      if (!productId) return;
      setErr(null);
      setEnriching(true);
      try {
        const e = await enrichProduct(productId);
        setForm((f) => ({
          ...f,
          daysToMaturity: f.daysToMaturity || e.daysToMaturity,
          sun: f.sun || e.sun,
          hardinessZones: f.hardinessZones || e.hardinessZones,
          latinName: f.latinName || e.latinName,
          seedCount: f.seedCount || e.seedCount,
          weightGrams: f.weightGrams || e.weightGrams,
          shortDescription: f.shortDescription || e.shortDescription,
        }));
        setEnrichNotes(e.notes);
        setSaved(false);
      } catch (err) {
        setErr((err as Error).message);
      } finally {
        setEnriching(false);
      }
    });

  const submit = () =>
    start(async () => {
      setErr(null);
      try {
        if (productId) {
          await updateProduct(productId, form);
          setSaved(true);
          router.refresh();
        } else {
          const { id } = await createProduct(form);
          router.push(`/admin/products/${id}/edit`);
        }
      } catch (e) {
        setErr((e as Error).message);
      }
    });

  return (
    <div className="max-w-3xl space-y-8">
      {/* Basics */}
      <section className="rounded-xl border border-sand bg-white p-5">
        <h2 className="mb-4 font-medium text-forest">Basics</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" value={form.name} onChange={(v) => set("name", v)} />
          <Field label="Slug (URL)" value={form.slug} onChange={(v) => set("slug", v)} />
          <Field label="SKU" value={form.sku} onChange={(v) => set("sku", v)} />
          <div>
            <label className={lbl}>Supplier</label>
            <select value={form.supplier} onChange={(e) => set("supplier", e.target.value)} className={input}>
              <option value="">-</option>
              {SUPPLIERS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <Field label="Price ($)" type="number" value={form.price} onChange={(v) => set("price", v)} />
          <Field label="Compare-at ($)" type="number" value={form.compareAt} onChange={(v) => set("compareAt", v)} />
          <Field label="Unit cost ($)" type="number" value={form.cost} onChange={(v) => set("cost", v)} />
          <Field label="Stock" type="number" value={form.stock} onChange={(v) => set("stock", v)} />
        </div>
        {(() => {
          const priceC = Math.round((parseFloat(form.price) || 0) * 100);
          const costC = form.cost.trim() ? Math.round(parseFloat(form.cost) * 100) : null;
          const m = computeMargin(priceC, costC);
          if (!m.known || priceC <= 0) return null;
          return (
            <p className={`mt-3 text-sm ${m.marginCents < 0 ? "text-clay" : "text-stone"}`}>
              Est. margin <strong className="text-ink">{formatPrice(m.marginCents)}</strong> ({Math.round(m.marginPct * 100)}%) per sale, after packaging and payment fees. You can spend up to{" "}
              <strong className="text-ink">{formatPrice(m.maxAcquisitionCents)}</strong> to acquire a sale and break even.
            </p>
          );
        })()}
        <div className="mt-4">
          <label className={lbl}>Supplier reorder URL</label>
          <div className="flex items-center gap-2">
            <input
              value={form.supplierUrl}
              onChange={(e) => set("supplierUrl", e.target.value)}
              placeholder="https://supplier.com/product..."
              className={input}
            />
            {form.supplierUrl && (
              <a
                href={form.supplierUrl}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 rounded-full border border-moss px-4 py-2 text-xs font-medium text-moss-600 transition hover:bg-moss hover:text-cream"
              >
                Reorder ↗
              </a>
            )}
          </div>
        </div>
        <div className="mt-4 flex gap-6">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} className="accent-moss" />
            Enabled (visible on store)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.featured} onChange={(e) => set("featured", e.target.checked)} className="accent-moss" />
            Featured
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.organic} onChange={(e) => set("organic", e.target.checked)} className="accent-moss" />
            Organic
          </label>
        </div>
      </section>

      {/* Details */}
      <section className="rounded-xl border border-sand bg-white p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-medium text-forest">Details</h2>
          {productId && (
            <button
              type="button"
              onClick={enrich}
              disabled={enriching || pending}
              className="rounded-full border border-moss px-4 py-1.5 text-sm font-medium text-moss-600 transition hover:bg-moss hover:text-cream disabled:opacity-50"
            >
              {enriching ? "Enriching…" : "Enrich from description"}
            </button>
          )}
        </div>
        {enrichNotes.length > 0 && (
          <div className="mb-4 rounded-lg border border-ochre/40 bg-ochre/10 p-3 text-xs text-ink">
            <p className="mb-1 font-medium">Filled blank fields only. Review before saving:</p>
            <ul className="space-y-0.5">
              {enrichNotes.map((n, i) => (
                <li key={i}>• {n}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="space-y-4">
          <div>
            <label className={lbl}>Short description</label>
            <textarea value={form.shortDescription} onChange={(e) => set("shortDescription", e.target.value)} rows={2} className={input} />
          </div>
          <div>
            <label className={lbl}>Description (HTML)</label>
            <textarea value={form.description} onChange={(e) => set("description", e.target.value)} rows={6} className={input} />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Days to maturity" type="number" value={form.daysToMaturity} onChange={(v) => set("daysToMaturity", v)} />
            <div>
              <label className={lbl}>Sun</label>
              <select value={form.sun} onChange={(e) => set("sun", e.target.value)} className={input}>
                {SUN.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </div>
            <Field label="Hardiness zones" value={form.hardinessZones} onChange={(v) => set("hardinessZones", v)} />
            <Field label="Latin name" value={form.latinName} onChange={(v) => set("latinName", v)} />
            <Field label="Seeds per packet" type="number" value={form.seedCount} onChange={(v) => set("seedCount", v)} />
            <Field label="Packet weight (g)" type="number" value={form.weightGrams} onChange={(v) => set("weightGrams", v)} />
          </div>
          <div>
            <label className={lbl}>Primary image URL</label>
            <input
              value={form.imageUrl}
              onChange={(e) => set("imageUrl", e.target.value)}
              placeholder="https://… a photo you're licensed to use"
              className={input}
            />
            <p className="mt-1 text-xs text-stone">
              Paste a licensed photo URL, or upload one from your computer. Use only images you have the rights to.
            </p>
            <div className="mt-2">
              <label className="inline-flex cursor-pointer items-center rounded-full border border-sand px-4 py-2 text-xs font-medium text-ink transition hover:border-moss">
                {uploading ? "Uploading…" : "Upload from computer"}
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploading}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) uploadFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            {form.imageUrl && (
              <div className="relative mt-2 h-24 w-24 overflow-hidden rounded-lg border border-sand bg-parchment">
                <Image src={form.imageUrl} alt="" fill sizes="96px" className="object-cover" unoptimized />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* SEO */}
      <section className="rounded-xl border border-sand bg-white p-5">
        <h2 className="mb-4 font-medium text-forest">SEO</h2>
        <div className="space-y-4">
          <Field label="SEO title" value={form.seoTitle} onChange={(v) => set("seoTitle", v)} />
          <div>
            <label className={lbl}>SEO description</label>
            <textarea value={form.seoDescription} onChange={(e) => set("seoDescription", e.target.value)} rows={2} className={input} />
          </div>
        </div>
      </section>

      {err && <p className="text-sm text-clay">{err}</p>}
      <div className="flex items-center gap-3">
        <button
          onClick={submit}
          disabled={pending}
          className="rounded-full bg-moss px-7 py-2.5 font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
        >
          {pending ? "Saving…" : saved ? "Saved ✓" : productId ? "Save changes" : "Create product"}
        </button>
        <button onClick={() => router.push("/admin/products")} className="text-sm text-stone hover:text-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}
