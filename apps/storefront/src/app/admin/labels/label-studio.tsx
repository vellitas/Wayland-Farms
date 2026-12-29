"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LabelProduct } from "@/lib/planting";
import { SHIPPER_LINE } from "@/lib/site";
import { W, H, drawLabel, type LabelParams } from "@/lib/label-canvas";

// Local print agent (scripts/label-agent.py) listening on the Mac next to the printer.
const AGENT_URL = "http://localhost:7777";

type Mode = "fbm" | "amazon";

export function LabelStudio({ products, siteUrl }: { products: LabelProduct[]; siteUrl: string }) {
  const [query, setQuery] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("fbm");
  const [fnsku, setFnsku] = useState("");
  const [name, setName] = useState("");
  const [seeds, setSeeds] = useState(10);
  const [netWeight, setNetWeight] = useState(16); // for weight-based items (honey, powder)
  const [weightUnit, setWeightUnit] = useState<"oz" | "g">("oz");
  const [origin, setOrigin] = useState("Product of USA");
  const [year, setYear] = useState(new Date().getFullYear());
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const printRef = useRef<HTMLImageElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Local print agent (scripts/label-agent.py): one-click batch printing with no cut.
  const [qty, setQty] = useState(1);
  const [agent, setAgent] = useState<null | boolean>(null); // null=checking, true=ready, false=absent
  const [printing, setPrinting] = useState(false);
  const [printMsg, setPrintMsg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`${AGENT_URL}/health`)
      .then((r) => r.json())
      .then((j) => { if (live) setAgent(Boolean(j?.ok && j?.configured)); })
      .catch(() => { if (live) setAgent(false); });
    return () => { live = false; };
  }, []);

  function printViaAgent() {
    const canvas = canvasRef.current;
    if (!canvas || !selected) return;
    setPrinting(true); setPrintMsg(null);
    fetch(`${AGENT_URL}/print`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ png: canvas.toDataURL("image/png"), quantity: qty, cut: false }),
    })
      .then((r) => r.json())
      .then((j) => setPrintMsg(j?.ok ? `Sent ${j.printed} label${j.printed === 1 ? "" : "s"} to the printer (one strip, no cut).` : `Error: ${j?.error ?? "print failed"}`))
      .catch((e) => setPrintMsg(`Could not reach the print agent: ${e.message}`))
      .finally(() => setPrinting(false));
  }

  const selected = useMemo(() => products.find((p) => p.slug === slug) ?? null, [products, slug]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 40);
    return products.filter((p) => p.canonicalName.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)).slice(0, 40);
  }, [products, query]);

  // When a product is chosen, seed the editable fields from its record.
  function choose(p: LabelProduct) {
    setSlug(p.slug);
    // Food (honey, powder) uses its plain product name; seeds use the "Crop: Variety" house form.
    setName(p.measure === "weight" ? p.name : p.canonicalName);
    setSeeds(p.seedCount && p.seedCount > 0 ? p.seedCount : 10);
    if (p.measure === "weight") {
      // Powders ship in 1 oz packets; honey in 16 oz jars. Editable before printing.
      setNetWeight(p.sku.startsWith("POW.") ? 1 : 16);
      setWeightUnit("oz");
    }
  }

  const plantUrl = selected ? `${siteUrl}/plant/${selected.slug}` : "";
  const productUrl = selected ? `${siteUrl}/product/${selected.slug}` : "";
  // Seeds link to the planting guide (replaces the planting sticker); honey/powder,
  // which have nothing to plant, link to the product listing so buyers can reorder.
  const qrUrl = selected ? (selected.measure === "weight" ? productUrl : plantUrl) : "";

  // Redraw whenever anything changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !selected) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let cancelled = false;

    (async () => {
      const [{ default: QRCode }, bwip] = await Promise.all([import("qrcode"), import("bwip-js")]);
      if (cancelled) return;
      const params: LabelParams = {
        mode, name, canonicalName: selected.canonicalName,
        measureKind: selected.measure, seeds, netWeight, weightUnit,
        origin, year, organic: selected.organic, fnsku, qrUrl, shipperLine: SHIPPER_LINE,
        germPct: selected.germPct, germDate: selected.germDate, lot: selected.lot,
        belowStandard: selected.belowStandard, overPound: selected.overPound,
      };
      await drawLabel(ctx, { QRCode, bwip: bwip as unknown as { default: { toCanvas: (c: HTMLCanvasElement, o: Record<string, unknown>) => void } } }, params);
      if (cancelled) return;
      if (printRef.current) printRef.current.src = canvas.toDataURL("image/png");
    })();

    return () => { cancelled = true; };
  }, [selected, mode, fnsku, name, seeds, netWeight, weightUnit, origin, year, qrUrl]);

  function download() {
    const canvas = canvasRef.current;
    if (!canvas || !selected) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `label-${selected.slug}-${mode}.png`;
    a.click();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      {/* Picker */}
      <div className="rounded-xl border border-sand bg-white p-4">
        <label className="text-xs font-medium uppercase tracking-wide text-stone">Variety</label>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name or SKU…"
          className="mt-1 w-full rounded-lg border border-sand px-3 py-2 text-sm"
        />
        <div className="mt-2 max-h-72 divide-y divide-sand/70 overflow-y-auto rounded-lg border border-sand/60">
          {matches.map((p) => (
            <button
              key={p.slug}
              onClick={() => choose(p)}
              className={`block w-full px-3 py-1.5 text-left text-sm hover:bg-parchment ${selected?.slug === p.slug ? "bg-moss/10 font-medium text-forest" : "text-ink"}`}
            >
              {p.canonicalName}
              <span className="block text-[11px] text-stone">{p.sku}{p.seedCount ? ` · ${p.seedCount} seeds` : ""}</span>
            </button>
          ))}
          {matches.length === 0 && <p className="px-3 py-2 text-sm text-stone">No matches.</p>}
        </div>
      </div>

      {/* Editor + preview */}
      <div className="rounded-xl border border-sand bg-white p-5">
        {!selected ? (
          <p className="text-sm text-stone">Pick a variety to build its label.</p>
        ) : (
          <>
            <div className="mb-4 inline-flex rounded-lg border border-sand p-0.5 text-sm">
              {(["fbm", "amazon"] as Mode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`rounded-md px-3 py-1.5 ${mode === m ? "bg-forest text-cream" : "text-stone hover:text-ink"}`}
                >
                  {m === "fbm" ? "Website / FBM" : "Amazon (FBA)"}
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Label name">
                <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-sand px-3 py-2 text-sm" />
              </Field>
              {selected.measure === "weight" ? (
                <Field label="Net weight">
                  <div className="flex gap-2">
                    <input type="number" min={0.1} step={0.1} value={netWeight} onChange={(e) => setNetWeight(Math.max(0.1, Number(e.target.value)))} className="w-full rounded-lg border border-sand px-3 py-2 text-sm" />
                    <select value={weightUnit} onChange={(e) => setWeightUnit(e.target.value as "oz" | "g")} className="rounded-lg border border-sand px-2 py-2 text-sm">
                      <option value="oz">oz</option>
                      <option value="g">g</option>
                    </select>
                  </div>
                </Field>
              ) : (
                <Field label="Seeds">
                  <input type="number" min={1} value={seeds} onChange={(e) => setSeeds(Math.max(1, Number(e.target.value)))} className="w-full rounded-lg border border-sand px-3 py-2 text-sm" />
                </Field>
              )}
              <Field label="Origin">
                <input value={origin} onChange={(e) => setOrigin(e.target.value)} className="w-full rounded-lg border border-sand px-3 py-2 text-sm" />
              </Field>
              <Field label="Pack year">
                <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-full rounded-lg border border-sand px-3 py-2 text-sm" />
              </Field>
              {mode === "amazon" && (
                <Field label="FNSKU (barcode)">
                  <input value={fnsku} onChange={(e) => setFnsku(e.target.value.toUpperCase())} placeholder="X0020LKDKL" className="w-full rounded-lg border border-sand px-3 py-2 font-mono text-sm uppercase" />
                </Field>
              )}
            </div>

            <div className="mt-5">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-stone">Preview (actual size 1.1&quot; × 2.4&quot;)</p>
              <canvas
                ref={canvasRef}
                width={W}
                height={H}
                className="rounded-md border border-sand shadow-sm"
                style={{ width: 480, height: 220 }}
              />
              <p className="mt-2 text-xs text-stone">QR → {qrUrl}</p>
            </div>

            {/* Primary path: the local agent prints a batch in one click, no cut. */}
            {agent && (
              <div className="mt-5 flex flex-wrap items-end gap-3 rounded-lg border border-moss/40 bg-moss/5 p-3">
                <label className="text-xs font-medium uppercase tracking-wide text-stone">
                  Quantity
                  <input type="number" min={1} max={1000} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(1000, Number(e.target.value))))} className="mt-1 block w-24 rounded-lg border border-sand px-2 py-1.5 text-sm" />
                </label>
                <button onClick={printViaAgent} disabled={printing} className="rounded-lg bg-moss px-5 py-2 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
                  {printing ? "Printing…" : `Print ×${qty} to Brother`}
                </button>
                <span className="text-xs text-moss-600">Agent connected · prints as one strip (no cut)</span>
              </div>
            )}
            {printMsg && <p className={`mt-2 text-sm ${printMsg.startsWith("Error") || printMsg.startsWith("Could not") ? "text-clay" : "text-moss-600"}`}>{printMsg}</p>}

            <div className="mt-4 flex flex-wrap gap-3">
              <button onClick={() => window.print()} className="rounded-lg border border-forest px-4 py-2 text-sm font-medium text-forest hover:bg-parchment">
                Print via browser
              </button>
              <button onClick={download} className="rounded-lg border border-forest px-4 py-2 text-sm font-medium text-forest hover:bg-parchment">
                Download PNG
              </button>
            </div>
            <p className="mt-2 text-xs text-stone">
              {agent === false && (
                <>Start the print agent for one-click batches: <code className="rounded bg-parchment px-1">python3 scripts/label-agent.py</code> (set BROTHER_QL_PRINTER first). </>
              )}
              Browser print is a single DK-1209 label; use the dialog&rsquo;s <strong>Copies</strong> for a batch. Pick the QL-820NWB with the DK-1209 (29mm × 62mm) label.
            </p>
          </>
        )}
      </div>

      {/* Print target: portaled to <body> so it is a direct child. The print CSS hides
          every other body child, collapsing the job to exactly one 62x29mm page (so a
          "Copies: N" prints N labels, not an N-times-taller document). */}
      {mounted && createPortal(<img ref={printRef} id="label-print" alt="" />, document.body)}
      <style>{`
        #label-print { display: none; }
        @media print {
          @page { size: 62mm 29mm; margin: 0; }
          html, body { margin: 0 !important; padding: 0 !important; }
          body > *:not(#label-print) { display: none !important; }
          #label-print { display: block !important; width: 62mm; height: 29mm; }
        }
      `}</style>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs font-medium uppercase tracking-wide text-stone">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}
