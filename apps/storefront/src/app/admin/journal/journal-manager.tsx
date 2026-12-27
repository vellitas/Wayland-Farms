"use client";

import { useState, useTransition, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  generateJournalDraft,
  generateVarietyGuideDraft,
  listGuideableProducts,
  saveJournalPost,
  setJournalPublished,
  scheduleJournalPost,
  deleteJournalPost,
  type JournalInput,
} from "../actions";
import { RichTextEditor } from "./rich-text-editor";

export type AdminPost = {
  id: string;
  slug: string;
  title: string;
  dek: string;
  category: string;
  bodyHtml: string;
  faqs: { q: string; a: string }[];
  readingMinutes: number;
  status: string;
  publishAt: string | null;
  updatedAt: string;
};

type Editor = JournalInput & { id?: string; reviewFlags?: string[] };

const EMPTY: Editor = { title: "", slug: "", dek: "", category: "Growing", bodyHtml: "", faqs: [], readingMinutes: 5 };

const input = "w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss";
const lbl = "block text-xs font-medium uppercase tracking-wide text-stone mb-1";

export function JournalManager({ initialPosts }: { initialPosts: AdminPost[] }) {
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const working = pending || busy !== null;

  // Grower's Guide generator: pick a product, optionally add first-hand notes.
  const [products, setProducts] = useState<{ id: string; name: string; slug: string }[]>([]);
  const [guideProductId, setGuideProductId] = useState("");
  const [guideNotes, setGuideNotes] = useState("");
  useEffect(() => { listGuideableProducts().then(setProducts).catch(() => {}); }, []);

  // Scroll the editor into view when it opens (not on every keystroke), so clicking
  // Edit on a post lower in the list gives clear feedback instead of silently opening above.
  const editorRef = useRef<HTMLElement>(null);
  const [openTick, setOpenTick] = useState(0);
  const openEditor = () => setOpenTick((t) => t + 1);
  useEffect(() => { if (openTick) editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [openTick]);

  const set = <K extends keyof Editor>(k: K, v: Editor[K]) => setEditor((e) => (e ? { ...e, [k]: v } : e));

  const generate = () =>
    start(async () => {
      setErr(null);
      setBusy("gen");
      try {
        const p = await generateJournalDraft(topic);
        setEditor({ ...p });
        setTopic("");
        openEditor();
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    });

  const generateGuide = () =>
    start(async () => {
      setErr(null);
      setBusy("guide");
      try {
        const g = await generateVarietyGuideDraft(guideProductId, guideNotes);
        setEditor({
          title: g.title, slug: g.slug, dek: g.dek, category: g.category,
          bodyHtml: g.bodyHtml, faqs: g.faqs, readingMinutes: g.readingMinutes,
          productId: g.productId, reviewFlags: g.reviewFlags,
        });
        setGuideNotes("");
        openEditor();
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    });

  const save = () =>
    start(async () => {
      if (!editor) return;
      setErr(null);
      setBusy("save");
      try {
        await saveJournalPost(editor);
        setEditor(null);
        router.refresh();
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    });

  const publishToggle = (p: AdminPost) =>
    start(async () => {
      setBusy(p.id);
      try {
        await setJournalPublished(p.id, p.status !== "published");
        router.refresh();
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    });

  const remove = (p: AdminPost) =>
    start(async () => {
      if (!confirm(`Delete "${p.title}"? This cannot be undone.`)) return;
      setBusy(p.id);
      try {
        await deleteJournalPost(p.id);
        router.refresh();
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    });

  const schedule = (p: AdminPost, iso: string | null) =>
    start(async () => {
      setErr(null);
      setBusy(p.id);
      try {
        await scheduleJournalPost(p.id, iso);
        router.refresh();
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    });

  const editExisting = (p: AdminPost) => {
    setEditor({
      id: p.id,
      title: p.title,
      slug: p.slug,
      dek: p.dek,
      category: p.category,
      bodyHtml: p.bodyHtml,
      faqs: p.faqs,
      readingMinutes: p.readingMinutes,
    });
    openEditor();
  };

  return (
    <div className="space-y-8">
      {/* Generator */}
      <section className="rounded-xl border border-moss/30 bg-parchment p-5">
        <h2 className="font-medium text-forest">Draft a new post</h2>
        <p className="mt-1 text-sm text-stone">
          Give Claude a topic or angle. It writes a full, fact-based guide with FAQs for you to review.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Growing habaneros from seed in a short season"
            className={`${input} flex-1 min-w-[16rem]`}
          />
          <button
            onClick={generate}
            disabled={working || !topic.trim()}
            className="rounded-full bg-moss px-5 py-2 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
          >
            {busy === "gen" ? "Writing…" : "Generate draft"}
          </button>
          <button
            onClick={() => { setEditor({ ...EMPTY }); openEditor(); }}
            disabled={working}
            className="rounded-full border border-moss px-5 py-2 text-sm font-medium text-moss-600 transition hover:bg-moss hover:text-cream disabled:opacity-50"
          >
            Write from scratch
          </button>
        </div>
        {err && <p className="mt-3 text-sm text-clay">{err}</p>}
      </section>

      {/* Grower's Guide generator, grounded in a product's real data + first-hand notes */}
      <section className="rounded-xl border border-clay/30 bg-parchment p-5">
        <h2 className="font-medium text-forest">Write a Grower's Guide for a variety</h2>
        <p className="mt-1 text-sm text-stone">
          Pick a variety you stock. Claude drafts an authoritative guide grounded in its real data
          (heat, days to maturity, Latin name) and links it to the listing. Add your own first-hand
          growing notes to make it genuinely ours, that is what answer engines cite.
        </p>
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            <select
              value={guideProductId}
              onChange={(e) => setGuideProductId(e.target.value)}
              className={`${input} flex-1 min-w-[16rem]`}
            >
              <option value="">Select a variety…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <button
              onClick={generateGuide}
              disabled={working || !guideProductId}
              className="rounded-full bg-clay px-5 py-2 text-sm font-medium text-cream transition hover:bg-clay/90 disabled:opacity-50"
            >
              {busy === "guide" ? "Writing…" : "Generate guide"}
            </button>
          </div>
          <textarea
            value={guideNotes}
            onChange={(e) => setGuideNotes(e.target.value)}
            placeholder="Optional but powerful: your first-hand notes. e.g. In our Loxahatchee trials this set fruit in ~100 days, germinates slowly (3+ weeks), best started indoors in January. Fruity, apricot-like flavor, great in ceviche."
            rows={3}
            className={input}
          />
        </div>
        {err && <p className="mt-3 text-sm text-clay">{err}</p>}
      </section>

      {/* Editor */}
      {editor && (
        <section ref={editorRef} className="scroll-mt-4 rounded-xl border-2 border-moss/40 bg-white p-5 ring-4 ring-moss/10">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-medium text-forest">{editor.id ? "Edit post" : "Review draft"}</h2>
            <button onClick={() => setEditor(null)} className="text-sm text-stone hover:text-ink">Close</button>
          </div>
          {editor.reviewFlags && editor.reviewFlags.length > 0 && (
            <div className="mb-4 rounded-lg border border-ochre/50 bg-ochre/10 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-ochre">Verify before publishing</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink/80">
                {editor.reviewFlags.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            </div>
          )}
          <div className="space-y-4">
            <div>
              <label className={lbl}>Title</label>
              <input value={editor.title} onChange={(e) => set("title", e.target.value)} className={input} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className={lbl}>Slug</label>
                <input value={editor.slug} onChange={(e) => set("slug", e.target.value)} className={input} />
              </div>
              <div>
                <label className={lbl}>Category</label>
                <input value={editor.category} onChange={(e) => set("category", e.target.value)} className={input} />
              </div>
              <div>
                <label className={lbl}>Reading minutes</label>
                <input type="number" value={editor.readingMinutes} onChange={(e) => set("readingMinutes", parseInt(e.target.value, 10) || 5)} className={input} />
              </div>
            </div>
            <div>
              <label className={lbl}>Dek (excerpt)</label>
              <textarea value={editor.dek} onChange={(e) => set("dek", e.target.value)} rows={2} className={input} />
            </div>
            <div>
              <label className={lbl}>Body (HTML)</label>
              <RichTextEditor value={editor.bodyHtml} onChange={(v) => set("bodyHtml", v)} />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <label className={lbl}>FAQs (power the FAQ schema)</label>
                <button
                  onClick={() => set("faqs", [...editor.faqs, { q: "", a: "" }])}
                  className="text-xs font-medium text-moss-600 hover:underline"
                >
                  + Add FAQ
                </button>
              </div>
              <div className="space-y-3">
                {editor.faqs.map((f, i) => (
                  <div key={i} className="rounded-lg border border-sand p-3">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 space-y-2">
                        <input
                          value={f.q}
                          onChange={(e) => set("faqs", editor.faqs.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))}
                          placeholder="Question"
                          className={input}
                        />
                        <textarea
                          value={f.a}
                          onChange={(e) => set("faqs", editor.faqs.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))}
                          placeholder="Answer"
                          rows={2}
                          className={input}
                        />
                      </div>
                      <button
                        onClick={() => set("faqs", editor.faqs.filter((_, j) => j !== i))}
                        className="shrink-0 text-xs text-clay hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={save}
                disabled={working}
                className="rounded-full bg-moss px-7 py-2.5 font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
              >
                {busy === "save" ? "Saving…" : editor.id ? "Save changes" : "Save as draft"}
              </button>
              <span className="text-sm text-stone">Saving keeps it a draft. Publish from the list below when ready.</span>
            </div>
          </div>
        </section>
      )}

      {/* Posts list */}
      <section>
        <h2 className="mb-3 font-medium text-forest">Posts</h2>
        {initialPosts.length === 0 ? (
          <p className="text-sm text-stone">No posts yet. Draft one above.</p>
        ) : (
          <ul className="divide-y divide-sand rounded-xl border border-sand bg-white">
            {initialPosts.map((p) => (
              <PostRow
                key={p.id}
                p={p}
                working={working}
                busy={busy === p.id}
                onEdit={() => editExisting(p)}
                onPublishToggle={() => publishToggle(p)}
                onSchedule={(iso) => schedule(p, iso)}
                onDelete={() => remove(p)}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function fmt(iso: string) {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function PostRow({
  p,
  working,
  busy,
  onEdit,
  onPublishToggle,
  onSchedule,
  onDelete,
}: {
  p: AdminPost;
  working: boolean;
  busy: boolean;
  onEdit: () => void;
  onPublishToggle: () => void;
  onSchedule: (iso: string | null) => void;
  onDelete: () => void;
}) {
  const [when, setWhen] = useState("");
  const scheduled = p.status === "scheduled";
  const published = p.status === "published";

  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-forest">{p.title}</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              published ? "bg-moss/15 text-moss-600" : scheduled ? "bg-sage/20 text-forest" : "bg-ochre/15 text-ink"
            }`}
          >
            {published ? "Published" : scheduled ? "Scheduled" : "Draft"}
          </span>
          <span className="rounded-full bg-sand px-2 py-0.5 text-xs text-stone">{p.category}</span>
          {scheduled && p.publishAt && (
            <span className="text-xs text-stone">goes live {fmt(p.publishAt)}</span>
          )}
        </div>
        <p className="mt-1 truncate text-sm text-stone">{p.dek}</p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-3 text-sm">
        {!published && (
          <span className="flex items-center gap-1.5">
            <input
              type="datetime-local"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
              className="rounded-lg border border-sand px-2 py-1 text-xs outline-none focus:border-moss"
            />
            <button
              onClick={() => when && onSchedule(new Date(when).toISOString())}
              disabled={working || !when}
              className="rounded-full border border-moss px-3 py-1 text-xs font-medium text-moss-600 transition hover:bg-moss hover:text-cream disabled:opacity-40"
            >
              Schedule
            </button>
          </span>
        )}
        {scheduled && (
          <button onClick={() => onSchedule(null)} disabled={working} className="text-ink hover:underline disabled:opacity-50">Unschedule</button>
        )}
        <a href={`/journal/${p.slug}`} target="_blank" rel="noreferrer" className="text-moss hover:underline">View ↗</a>
        <button onClick={onEdit} disabled={working} className="text-ink hover:underline disabled:opacity-50">Edit</button>
        <button onClick={onPublishToggle} disabled={working} className="font-medium text-moss-600 hover:underline disabled:opacity-50">
          {busy ? "…" : published ? "Unpublish" : "Publish now"}
        </button>
        <button onClick={onDelete} disabled={working} className="text-clay hover:underline disabled:opacity-50">Delete</button>
      </div>
    </li>
  );
}
