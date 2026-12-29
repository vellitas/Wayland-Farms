"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LabelProduct } from "@/lib/planting";
import { SHIPPER_LINE } from "@/lib/site";

// DK-1209 (29 x 62 mm) printable area in brother_ql's exact dots at 300 dpi: 306 x 696.
// We draw landscape (long edge = width) and let brother_ql rotate it onto the label,
// so the exported PNG maps 1:1 to the printable area with no scaling or distortion.
const W = 696;
const H = 306;
const BRAND = "WAYLAND CHILES";
// Local print agent (scripts/label-agent.py) listening on the Mac next to the printer.
const AGENT_URL = "http://localhost:7777";
// Match the Brother P-touch product labels (Century Schoolbook), fall back gracefully.
const SERIF = "'Century Schoolbook', Georgia, 'Times New Roman', serif";

type Mode = "fbm" | "amazon";

/** Set ctx.font to the largest size (from base down to min) at which `text` fits maxW. Returns the px used. */
function fitFont(ctx: CanvasRenderingContext2D, text: string, maxW: number, basePx: number, minPx: number, font: (px: number) => string): number {
  let px = basePx;
  ctx.font = font(px);
  while (px > minPx && ctx.measureText(text).width > maxW) {
    px -= 1;
    ctx.font = font(px);
  }
  return px;
}

/** Net-contents line for weight-based items, with the FDA dual US + metric declaration. */
function netContents(value: number, unit: "oz" | "g"): string {
  if (unit === "oz") return `Net wt ${value} oz (${Math.round(value * 28.3495)} g)`;
  return `Net wt ${value} g (${(value / 28.3495).toFixed(1)} oz)`;
}

/** Lay a title into at most two lines, shrinking the font until it fits. */
function layoutTitle(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxPx: number, minPx: number) {
  for (let px = maxPx; px >= minPx; px--) {
    ctx.font = `bold ${px}px Georgia, 'Times New Roman', serif`;
    const words = text.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = "";
    let overflow = false;
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(t).width <= maxWidth) cur = t;
      else {
        if (cur) lines.push(cur);
        cur = w;
        if (ctx.measureText(w).width > maxWidth) overflow = true;
      }
    }
    if (cur) lines.push(cur);
    if (!overflow && lines.length <= 2) return { px, lines };
  }
  ctx.font = `bold ${minPx}px Georgia, serif`;
  return { px: minPx, lines: [text] };
}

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
    setName(p.canonicalName);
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

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#000000";
      ctx.textBaseline = "alphabetic";

      const amazon = mode === "amazon";
      const isWeight = selected.measure === "weight";
      const leftX = 30;
      // Every retail/FBM label (seed and food) carries a QR on the right. Only the lean
      // FBA barcode label drops it. Sized large to fill the label height.
      const qrSize = 224;
      const qrX = W - qrSize - 8; // nudged toward the right edge
      const qrY = Math.round((H - qrSize) / 2);
      const maxTextW = amazon ? W - leftX - 24 : qrX - 22 - leftX;

      // Amazon/FBA: Code 128 FNSKU barcode across the top, as large as the label allows.
      let topY = 28;
      if (amazon && fnsku.trim()) {
        try {
          const bc = document.createElement("canvas");
          bwip.default.toCanvas(bc, {
            bcid: "code128", text: fnsku.trim().toUpperCase(), scale: 3, height: 16, includetext: false, backgroundcolor: "FFFFFF",
          });
          const bw = Math.min(W - 80, bc.width);
          const bh = 96;
          ctx.drawImage(bc, (W - bw) / 2, 10, bw, bh);
          ctx.font = "22px 'Courier New', monospace";
          ctx.textAlign = "center";
          ctx.fillText(fnsku.trim().toUpperCase(), W / 2, 10 + bh + 22);
          topY = 10 + bh + 42;
        } catch {
          ctx.font = "16px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("invalid barcode text", W / 2, 40);
          topY = 60;
        }
      }

      // Mirrors the Brother P-touch design: a small brand eyebrow, the product name as the
      // hero, a tidy facts block (measure / origin + pack year / website), the producer
      // line along the bottom, and the QR on the right.
      ctx.textAlign = "left";
      ctx.font = `bold 22px ${SERIF}`;
      ctx.fillText(BRAND, leftX, topY + 22);

      // Product name (editable), up to two lines.
      const titleTop = topY + 34;
      const { px, lines } = layoutTitle(ctx, name || selected.canonicalName, maxTextW, amazon ? 30 : 36, 18);
      ctx.font = `bold ${px}px ${SERIF}`;
      lines.forEach((ln, i) => ctx.fillText(ln, leftX, titleTop + px + i * (px + 4)));
      let y = titleTop + px + (lines.length - 1) * (px + 4) + 30;

      // Facts block: uniform size, each line shrunk to fit left of the QR (no overlap).
      // Measure + website are bold, the origin/year line is regular, like the P-touch label.
      const FACT = 22;
      const measure = isWeight ? netContents(netWeight, weightUnit) : `${seeds} seeds`;
      fitFont(ctx, measure, maxTextW, FACT, 14, (p) => `bold ${p}px ${SERIF}`);
      ctx.fillText(measure, leftX, y);
      y += FACT + 6;

      const details = [origin.trim(), `Packed for ${year}`, selected.organic ? "Organic" : "", amazon ? "New" : ""].filter(Boolean).join(" · ");
      fitFont(ctx, details, maxTextW, FACT, 12, (p) => `${p}px ${SERIF}`);
      ctx.fillText(details, leftX, y);
      y += FACT + 6;

      if (!amazon) {
        fitFont(ctx, "waylandfarms.com", maxTextW, FACT, 14, (p) => `bold ${p}px ${SERIF}`);
        ctx.fillText("waylandfarms.com", leftX, y);
        y += FACT + 6;
      }

      // The FBA scan label stays lean (barcode + FNSKU + title + facts incl. condition).
      // The retail/FBM label carries the full Federal Seed Act block: germ-when-required,
      // shipper identification, and the planting QR.
      if (!amazon) {
        // Seed-specific: Federal Seed Act germ block (only when below standard or >1 lb)
        // and the planting QR. Weight-based food items (honey, powder) carry neither.
        if (!isWeight) {
          const showGerm = selected.germPct != null && (selected.belowStandard || selected.overPound);
          if (showGerm) {
            if (selected.belowStandard) {
              ctx.font = `bold 34px ${SERIF}`; // >= 8 pt at 300 dpi, conspicuous per 7 CFR 201.31
              ctx.fillText("BELOW STANDARD", leftX, y);
              y += 34;
            }
            ctx.font = `18px ${SERIF}`;
            ctx.fillText(`Germ ${selected.germPct}%${selected.germDate ? ` · Tested ${selected.germDate}` : ""}`, leftX, y);
          }
        }

        // Producer identification along the bottom (full width, below the QR). Required on
        // the seed packet (Federal Seed Act) and the food jar (FDA). Lot is seed-only.
        // Black and readable, matching the P-touch label. Shrinks to fit if it runs long.
        const producer = `${SHIPPER_LINE}${!isWeight && selected.lot ? ` · Lot ${selected.lot}` : ""}`;
        fitFont(ctx, producer, W - leftX - 20, 20, 13, (p) => `${p}px ${SERIF}`);
        ctx.fillText(producer, leftX, H - 14);

        // QR: planting guide for seeds, product listing for honey/powder.
        const qc = document.createElement("canvas");
        await QRCode.toCanvas(qc, qrUrl, { margin: 1, width: qrSize * 2, errorCorrectionLevel: "M" });
        if (cancelled) return;
        ctx.drawImage(qc, qrX, qrY, qrSize, qrSize);
      }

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
