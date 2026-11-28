"use client";

import Image from "next/image";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SUPPLIERS } from "@/lib/suppliers";
import { createProduct, updateProduct, type ProductInput } from "../actions";

const SUN: [string, string][] = [
  ["", "—"],
  ["full_sun", "Full sun"],
  ["part_sun", "Part sun"],
  ["part_shade", "Part shade"],
  ["full_shade", "Full shade"],
];

const input = "w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss";
const lbl = "block text-xs font-medium uppercase tracking-wide text-stone mb-1";

export function ProductForm({ productId, initial }: { productId?: string; initial: ProductInput }) {
  const router = useRouter();
  const [form, setForm] = useState<ProductInput>(initial);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const set = <K extends keyof ProductInput>(k: K, v: ProductInput[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setSaved(false);
  };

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

  const Field = ({ k, label, type = "text" }: { k: keyof ProductInput; label: string; type?: string }) => (
    <div>
      <label className={lbl}>{label}</label>
      <input
        type={type}
        value={form[k] as string}
        onChange={(e) => set(k, e.target.value as ProductInput[typeof k])}
        className={input}
      />
    </div>
  );

  return (
    <div className="max-w-3xl space-y-8">
      {/* Basics */}
      <section className="rounded-xl border border-sand bg-white p-5">
        <h2 className="mb-4 font-medium text-forest">Basics</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field k="name" label="Name" />
          <Field k="slug" label="Slug (URL)" />
          <Field k="sku" label="SKU" />
          <div>
            <label className={lbl}>Supplier</label>
            <select value={form.supplier} onChange={(e) => set("supplier", e.target.value)} className={input}>
              <option value="">—</option>
              {SUPPLIERS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <Field k="price" label="Price ($)" type="number" />
          <Field k="compareAt" label="Compare-at ($)" type="number" />
          <Field k="stock" label="Stock" type="number" />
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
        <h2 className="mb-4 font-medium text-forest">Details</h2>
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
            <Field k="daysToMaturity" label="Days to maturity" type="number" />
            <div>
              <label className={lbl}>Sun</label>
              <select value={form.sun} onChange={(e) => set("sun", e.target.value)} className={input}>
                {SUN.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </div>
            <Field k="hardinessZones" label="Hardiness zones" />
            <Field k="latinName" label="Latin name" />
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
              Paste a licensed photo URL. On save it&rsquo;s copied to our own storage. Use only images you have the rights to.
            </p>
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
          <Field k="seoTitle" label="SEO title" />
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
