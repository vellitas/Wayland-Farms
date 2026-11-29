"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import type { SeoRow } from "@/lib/seo";
import { generateSeo, applySeo } from "../actions";

export function SeoTable({ rows }: { rows: SeoRow[] }) {
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <Item key={r.id} row={r} />
      ))}
    </div>
  );
}

function Item({ row }: { row: SeoRow }) {
  const [pending, start] = useTransition();
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [drafted, setDrafted] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const gen = () =>
    start(async () => {
      setErr(null);
      try {
        const r = await generateSeo(row.id);
        setTitle(r.seoTitle);
        setDesc(r.seoDescription);
        setDrafted(true);
        setSaved(false);
      } catch (e) {
        setErr((e as Error).message);
      }
    });

  const apply = () =>
    start(async () => {
      setErr(null);
      try {
        await applySeo(row.id, title, desc);
        setSaved(true);
      } catch (e) {
        setErr((e as Error).message);
      }
    });

  const inp = "mt-1 w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-moss";
  const lab = "text-xs font-medium uppercase tracking-wide text-stone";

  return (
    <div className="rounded-xl border border-sand bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/admin/products/${row.id}/edit`} className="font-medium text-forest hover:text-moss">
            {row.name}
          </Link>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {row.issues.map((i) => (
              <span key={i} className="rounded-full bg-ochre/15 px-2 py-0.5 text-xs text-ink">{i}</span>
            ))}
            {row.units > 0 && (
              <span className="rounded-full bg-moss/10 px-2 py-0.5 text-xs text-moss-600">{row.units} sold</span>
            )}
          </div>
        </div>
        {!drafted && (
          <button
            onClick={gen}
            disabled={pending}
            className="shrink-0 rounded-full bg-moss px-4 py-1.5 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
          >
            {pending ? "Generating…" : "Generate with AI"}
          </button>
        )}
      </div>

      {!drafted ? (
        <div className="mt-3 space-y-1 text-xs text-stone">
          <p><span className="font-medium text-ink">Title:</span> {row.seoTitle || "(none)"} <span className="text-stone/70">({row.titleLen})</span></p>
          <p><span className="font-medium text-ink">Meta:</span> {row.seoDescription || "(none)"} <span className="text-stone/70">({row.descLen})</span></p>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <div>
            <label className={lab}>SEO title ({title.length}/60)</label>
            <input value={title} onChange={(e) => { setTitle(e.target.value); setSaved(false); }} className={inp} />
          </div>
          <div>
            <label className={lab}>Meta description ({desc.length}/155)</label>
            <textarea value={desc} onChange={(e) => { setDesc(e.target.value); setSaved(false); }} rows={2} className={inp} />
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={apply}
              disabled={pending}
              className="rounded-full bg-moss px-5 py-1.5 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
            >
              {pending ? "Saving…" : saved ? "Saved ✓" : "Apply"}
            </button>
            <button onClick={gen} disabled={pending} className="text-sm text-stone hover:text-ink">
              Regenerate
            </button>
          </div>
        </div>
      )}
      {err && <p className="mt-2 text-sm text-clay">{err}</p>}
    </div>
  );
}
