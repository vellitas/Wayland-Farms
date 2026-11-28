"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  createProductsBulk,
  draftProductFromSources,
  draftProductsBulk,
  type ProductInput,
} from "../actions";
import { ProductForm } from "./product-form";

type BulkItem = { url: string; result?: { draft: ProductInput; images: string[]; notes: string[] }; error?: string };

/**
 * Add-product workbench with an AI import panel.
 *
 * Single mode: combine one or more source URLs / pasted text into ONE product,
 *   drafted in our voice and pre-filled into the form below.
 * Bulk mode: draft one product per URL, review the batch, and create them all
 *   as disabled drafts to edit + enable individually.
 *
 * Licensed photos are re-hosted to Supabase Storage on save (see lib/storage.ts).
 */
export function ImportWorkbench({ base }: { base: ProductInput }) {
  const router = useRouter();
  const [mode, setMode] = useState<"single" | "bulk">("single");
  const [urls, setUrls] = useState("");
  const [text, setText] = useState("");
  const [licensed, setLicensed] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  // single mode
  const [draft, setDraft] = useState<ProductInput | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [version, setVersion] = useState(0);

  // bulk mode
  const [bulk, setBulk] = useState<BulkItem[] | null>(null);
  const [included, setIncluded] = useState<Set<number>>(new Set());

  const input =
    "w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss";

  const draftSingle = () =>
    start(async () => {
      setErr(null);
      try {
        const res = await draftProductFromSources({ urls: urls.split("\n"), text, licensed, base });
        setDraft(res.draft);
        setImages(res.images);
        setNotes(res.notes);
        setVersion((v) => v + 1);
      } catch (e) {
        setErr((e as Error).message);
      }
    });

  const draftBulk = () =>
    start(async () => {
      setErr(null);
      try {
        const res = await draftProductsBulk({ urls: urls.split("\n"), licensed, base });
        setBulk(res);
        setIncluded(new Set(res.map((r, i) => (r.result ? i : -1)).filter((i) => i >= 0)));
      } catch (e) {
        setErr((e as Error).message);
      }
    });

  const createBulk = () =>
    start(async () => {
      setErr(null);
      try {
        const drafts = (bulk ?? []).filter((_, i) => included.has(i)).map((b) => b.result!.draft);
        if (drafts.length === 0) return;
        await createProductsBulk(drafts);
        router.push("/admin/products");
      } catch (e) {
        setErr((e as Error).message);
      }
    });

  const pickImage = (url: string) => {
    setDraft((d) => (d ? { ...d, imageUrl: url } : d));
    setVersion((v) => v + 1);
  };

  const toggle = (i: number) =>
    setIncluded((prev) => {
      const next = new Set(prev);
      next.has(i) ? next.delete(i) : next.add(i);
      return next;
    });

  const Mode = ({ val, label }: { val: "single" | "bulk"; label: string }) => (
    <label className="flex items-center gap-1.5 text-sm">
      <input type="radio" checked={mode === val} onChange={() => setMode(val)} className="accent-moss" />
      {label}
    </label>
  );

  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-moss/30 bg-parchment p-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 className="font-medium text-forest">Draft with AI</h2>
          <span className="rounded-full bg-moss/15 px-2 py-0.5 text-xs font-medium text-moss-600">beta</span>
          <div className="ml-auto flex gap-4">
            <Mode val="single" label="One product" />
            <Mode val="bulk" label="One per URL (bulk)" />
          </div>
        </div>
        <p className="mt-1 text-sm text-stone">
          {mode === "single"
            ? "Combine the sources below into one listing, rewritten in our voice. Unknown facts are left blank — nothing is invented."
            : "Draft one product per URL. Review the batch, then create them as disabled drafts to edit and enable individually."}
        </p>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className={mode === "single" ? "" : "md:col-span-2"}>
            <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-stone">
              Source URLs (one per line{mode === "bulk" ? ", up to 10" : ""})
            </label>
            <textarea
              value={urls}
              onChange={(e) => setUrls(e.target.value)}
              rows={mode === "bulk" ? 6 : 4}
              placeholder={"https://www.highmowingseeds.com/...\nhttps://shop.seedsavers.org/..."}
              className={input}
            />
          </div>
          {mode === "single" && (
            <div>
              <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-stone">
                Or paste page text (for sites that block fetching)
              </label>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={4}
                placeholder="Paste the supplier's product description here…"
                className={input}
              />
            </div>
          )}
        </div>

        <label className="mt-3 flex items-start gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={licensed}
            onChange={(e) => setLicensed(e.target.checked)}
            className="mt-0.5 accent-moss"
          />
          <span>
            I am licensed to use the photos on these pages. Checking this surfaces the product photos;
            the one you keep is copied to our own storage on save.
          </span>
        </label>

        <div className="mt-4 flex items-center gap-3">
          <button
            onClick={mode === "single" ? draftSingle : draftBulk}
            disabled={pending}
            className="rounded-full bg-moss px-6 py-2.5 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
          >
            {pending ? "Drafting…" : mode === "single" ? "Draft with AI" : "Draft all"}
          </button>
          {err && <span className="text-sm text-clay">{err}</span>}
        </div>

        {/* Single-mode output */}
        {mode === "single" && notes.length > 0 && (
          <ul className="mt-4 space-y-1 rounded-lg border border-ochre/40 bg-ochre/10 p-3 text-xs text-ink">
            {notes.map((n, i) => (
              <li key={i}>• {n}</li>
            ))}
          </ul>
        )}
        {mode === "single" && images.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-stone">
              Licensed photos — click to use
            </p>
            <div className="flex flex-wrap gap-2">
              {images.map((url) => (
                <button
                  key={url}
                  onClick={() => pickImage(url)}
                  className={`relative h-20 w-20 overflow-hidden rounded-lg border-2 transition ${
                    draft?.imageUrl === url ? "border-moss" : "border-sand hover:border-moss/50"
                  }`}
                >
                  <Image src={url} alt="" fill sizes="80px" className="object-cover" unoptimized />
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Bulk review list */}
      {mode === "bulk" && bulk && (
        <section className="rounded-xl border border-sand bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-medium text-forest">
              {bulk.filter((b) => b.result).length} drafted · {included.size} selected
            </h2>
            <button
              onClick={createBulk}
              disabled={pending || included.size === 0}
              className="rounded-full bg-moss px-5 py-2 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
            >
              {pending ? "Creating…" : `Create ${included.size} as drafts`}
            </button>
          </div>
          <ul className="mt-4 divide-y divide-sand">
            {bulk.map((b, i) => (
              <li key={b.url} className="flex items-start gap-3 py-3">
                {b.result ? (
                  <>
                    <input
                      type="checkbox"
                      checked={included.has(i)}
                      onChange={() => toggle(i)}
                      className="mt-1 accent-moss"
                    />
                    <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded bg-parchment">
                      {b.result.images[0] && (
                        <Image src={b.result.images[0]} alt="" fill sizes="56px" className="object-cover" unoptimized />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-forest">{b.result.draft.name || "(untitled)"}</p>
                      <p className="truncate text-xs text-stone">{b.result.draft.shortDescription}</p>
                      <p className="mt-0.5 text-xs text-stone">
                        {b.result.draft.supplier || "—"}
                        {b.result.draft.daysToMaturity && ` · ${b.result.draft.daysToMaturity} days`}
                      </p>
                      {b.result.notes.length > 0 && (
                        <p className="mt-1 text-xs text-clay">⚠ {b.result.notes.join(" · ")}</p>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex-1 text-xs text-clay">
                    Couldn&apos;t draft {b.url} — {b.error}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-stone">
            Created products are disabled — review, set price &amp; stock, then enable from the product list.
          </p>
        </section>
      )}

      {/* Single-mode form */}
      {mode === "single" && <ProductForm key={version} initial={draft ?? base} />}
    </div>
  );
}
