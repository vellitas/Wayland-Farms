"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import type { SeoRow } from "@/lib/seo";
import { generateSeoBatch, applySeoBatch } from "../actions";

type Draft = { title: string; desc: string };

export function SeoTable({ rows }: { rows: SeoRow[] }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"all" | string | null>(null);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  const setDraft = (id: string, d: Draft) => setDrafts((p) => ({ ...p, [id]: d }));

  const genMany = (ids: string[], marker: "all" | string) =>
    start(async () => {
      setErr(null);
      setBusy(marker);
      try {
        const res = await generateSeoBatch(ids);
        setDrafts((prev) => {
          const next = { ...prev };
          for (const r of res) next[r.id] = { title: r.seoTitle, desc: r.seoDescription };
          return next;
        });
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    });

  const applyMany = (ids: string[], marker: "all" | string) =>
    start(async () => {
      setErr(null);
      setBusy(marker);
      try {
        const items = ids
          .map((id) => ({ id, d: drafts[id] }))
          .filter((x): x is { id: string; d: Draft } => !!x.d && !saved.has(x.id))
          .map((x) => ({ id: x.id, seoTitle: x.d.title, seoDescription: x.d.desc }));
        if (items.length === 0) return;
        await applySeoBatch(items);
        setSaved((prev) => new Set([...prev, ...items.map((i) => i.id)]));
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    });

  const draftedUnsaved = rows.filter((r) => drafts[r.id] && !saved.has(r.id)).length;
  const working = pending || busy !== null;

  return (
    <div>
      {/* Batch bar */}
      <div className="sticky top-0 z-10 mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-moss/30 bg-parchment px-4 py-3">
        <button
          onClick={() => genMany(rows.map((r) => r.id), "all")}
          disabled={working}
          className="rounded-full bg-moss px-5 py-2 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
        >
          {busy === "all" ? "Working…" : `Generate all ${rows.length}`}
        </button>
        <button
          onClick={() => applyMany(rows.map((r) => r.id), "all")}
          disabled={working || draftedUnsaved === 0}
          className="rounded-full border border-moss px-5 py-2 text-sm font-medium text-moss-600 transition hover:bg-moss hover:text-cream disabled:opacity-50"
        >
          Apply all {draftedUnsaved > 0 ? `(${draftedUnsaved})` : ""}
        </button>
        <span className="text-sm text-stone">
          {saved.size > 0 && `${saved.size} applied · `}Generate drafts, review, then apply in bulk.
        </span>
        {err && <span className="text-sm text-clay">{err}</span>}
      </div>

      <div className="space-y-3">
        {rows.map((r) => (
          <Item
            key={r.id}
            row={r}
            draft={drafts[r.id]}
            saved={saved.has(r.id)}
            busy={working}
            onChange={(d) => setDraft(r.id, d)}
            onGen={() => genMany([r.id], r.id)}
            onApply={() => applyMany([r.id], r.id)}
          />
        ))}
      </div>
    </div>
  );
}

function Item({
  row,
  draft,
  saved,
  busy,
  onChange,
  onGen,
  onApply,
}: {
  row: SeoRow;
  draft?: Draft;
  saved: boolean;
  busy: boolean;
  onChange: (d: Draft) => void;
  onGen: () => void;
  onApply: () => void;
}) {
  const inp = "mt-1 w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-moss";
  const lab = "text-xs font-medium uppercase tracking-wide text-stone";

  return (
    <div className={`rounded-xl border bg-white p-4 ${saved ? "border-moss/40" : "border-sand"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/admin/products/${row.id}/edit`} className="font-medium text-forest hover:text-moss">
            {row.name}
          </Link>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {saved && <span className="rounded-full bg-moss/15 px-2 py-0.5 text-xs font-medium text-moss-600">Applied ✓</span>}
            {!saved && row.issues.map((i) => (
              <span key={i} className="rounded-full bg-ochre/15 px-2 py-0.5 text-xs text-ink">{i}</span>
            ))}
            {row.units > 0 && <span className="rounded-full bg-sand px-2 py-0.5 text-xs text-stone">{row.units} sold</span>}
          </div>
        </div>
        {!draft && !saved && (
          <button
            onClick={onGen}
            disabled={busy}
            className="shrink-0 rounded-full bg-moss px-4 py-1.5 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
          >
            Generate
          </button>
        )}
      </div>

      {!draft ? (
        <div className="mt-3 space-y-1 text-xs text-stone">
          <p><span className="font-medium text-ink">Title:</span> {row.seoTitle || "(none)"} <span className="text-stone/70">({row.titleLen})</span></p>
          <p><span className="font-medium text-ink">Meta:</span> {row.seoDescription || "(none)"} <span className="text-stone/70">({row.descLen})</span></p>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <div>
            <label className={lab}>SEO title ({draft.title.length}/60)</label>
            <input value={draft.title} onChange={(e) => onChange({ ...draft, title: e.target.value })} className={inp} />
          </div>
          <div>
            <label className={lab}>Meta description ({draft.desc.length}/155)</label>
            <textarea value={draft.desc} onChange={(e) => onChange({ ...draft, desc: e.target.value })} rows={2} className={inp} />
          </div>
          {!saved && (
            <button
              onClick={onApply}
              disabled={busy}
              className="rounded-full bg-moss px-5 py-1.5 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
            >
              Apply
            </button>
          )}
        </div>
      )}
    </div>
  );
}
