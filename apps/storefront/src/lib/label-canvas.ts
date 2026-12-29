/**
 * Shared DK-1209 label drawing, used by both the admin label studio (live canvas) and
 * the dev render harness (scripts/render-label.mjs via Playwright), so a pixel-preview
 * always matches what prints. Pure: imports nothing. The QR and barcode libraries are
 * injected (deps) so this file bundles for a headless browser without pulling npm deps.
 *
 * Canvas is 696x306 (landscape), mapping 1:1 to the DK-1209 printable area; brother_ql /
 * the Brother driver rotate it onto the 29x62mm tape.
 */

export const W = 696;
export const H = 306;
export const BRAND = "WAYLAND CHILES";
// Matches the Brother P-touch product labels (Century Schoolbook); falls back gracefully.
export const SERIF = "'Century Schoolbook', Georgia, 'Times New Roman', serif";

export type LabelDeps = {
  // qrcode default export (QRCode.toCanvas) and bwip-js namespace (bwip.default.toCanvas).
  QRCode: { toCanvas: (canvas: HTMLCanvasElement, text: string, opts: Record<string, unknown>) => Promise<void> };
  bwip: { default: { toCanvas: (canvas: HTMLCanvasElement, opts: Record<string, unknown>) => void } };
};

export type LabelParams = {
  mode: "fbm" | "amazon";
  name: string;
  canonicalName: string;
  measureKind: "seeds" | "weight";
  seeds: number;
  netWeight: number;
  weightUnit: "oz" | "g";
  origin: string;
  year: number;
  organic: boolean;
  fnsku: string;
  qrUrl: string;
  shipperLine: string;
  germPct: number | null;
  germDate: string | null;
  lot: string | null;
  belowStandard: boolean;
  overPound: boolean;
};

/** Lay a title into at most two lines, shrinking the font until it fits. */
function layoutTitle(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxPx: number, minPx: number) {
  const words = text.split(/\s+/).filter(Boolean);
  for (let px = maxPx; px >= minPx; px--) {
    ctx.font = `bold ${px}px ${SERIF}`;
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const trial = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(trial).width <= maxWidth || !cur) cur = trial;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (lines.length <= 2 && lines.every((l) => ctx.measureText(l).width <= maxWidth)) return { px, lines };
  }
  ctx.font = `bold ${minPx}px ${SERIF}`;
  return { px: minPx, lines: [text] };
}

/** Set ctx.font to the largest size (base down to min) at which text fits maxW. Returns px used. */
function fitFont(ctx: CanvasRenderingContext2D, text: string, maxW: number, basePx: number, minPx: number, font: (px: number) => string): number {
  let px = basePx;
  ctx.font = font(px);
  while (px > minPx && ctx.measureText(text).width > maxW) { px -= 1; ctx.font = font(px); }
  return px;
}

/** Net-contents line for weight-based items, with the FDA dual US + metric declaration. */
function netContents(value: number, unit: "oz" | "g"): string {
  if (unit === "oz") return `Net wt ${value} oz (${Math.round(value * 28.3495)} g)`;
  return `Net wt ${value} g (${(value / 28.3495).toFixed(1)} oz)`;
}

export async function drawLabel(ctx: CanvasRenderingContext2D, deps: LabelDeps, p: LabelParams): Promise<void> {
  const { QRCode, bwip } = deps;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#000000";
  ctx.textBaseline = "alphabetic";

  const amazon = p.mode === "amazon";
  const isWeight = p.measureKind === "weight";
  const leftX = 30;
  const qrSize = 224;
  const qrX = W - qrSize - 8;
  const qrY = Math.round((H - qrSize) / 2);
  const maxTextW = amazon ? W - leftX - 24 : qrX - 22 - leftX;

  let topY = 28;
  if (amazon && p.fnsku.trim()) {
    try {
      const bc = document.createElement("canvas");
      bwip.default.toCanvas(bc, { bcid: "code128", text: p.fnsku.trim().toUpperCase(), scale: 3, height: 16, includetext: false, backgroundcolor: "FFFFFF" });
      const bw = Math.min(W - 80, bc.width);
      const bh = 96;
      ctx.drawImage(bc, (W - bw) / 2, 10, bw, bh);
      ctx.font = "22px 'Courier New', monospace";
      ctx.textAlign = "center";
      ctx.fillText(p.fnsku.trim().toUpperCase(), W / 2, 10 + bh + 22);
      topY = 10 + bh + 42;
    } catch {
      ctx.font = "16px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("invalid barcode text", W / 2, 40);
      topY = 60;
    }
  }

  // Small brand eyebrow, hero product name, tidy facts block, producer line, QR right.
  ctx.textAlign = "left";
  ctx.font = `bold 22px ${SERIF}`;
  ctx.fillText(BRAND, leftX, topY + 22);

  const titleTop = topY + 34;
  const { px, lines } = layoutTitle(ctx, p.name || p.canonicalName, maxTextW, amazon ? 30 : 36, 18);
  ctx.font = `bold ${px}px ${SERIF}`;
  lines.forEach((ln, i) => ctx.fillText(ln, leftX, titleTop + px + i * (px + 4)));
  let y = titleTop + px + (lines.length - 1) * (px + 4) + 30;

  const FACT = 22;
  const measure = isWeight ? netContents(p.netWeight, p.weightUnit) : `${p.seeds} seeds`;
  fitFont(ctx, measure, maxTextW, FACT, 14, (q) => `bold ${q}px ${SERIF}`);
  ctx.fillText(measure, leftX, y);
  y += FACT + 6;

  const details = [p.origin.trim(), `Packed for ${p.year}`, p.organic ? "Organic" : "", amazon ? "New" : ""].filter(Boolean).join(" · ");
  fitFont(ctx, details, maxTextW, FACT, 12, (q) => `${q}px ${SERIF}`);
  ctx.fillText(details, leftX, y);
  y += FACT + 6;

  if (!amazon) {
    fitFont(ctx, "waylandfarms.com", maxTextW, FACT, 14, (q) => `bold ${q}px ${SERIF}`);
    ctx.fillText("waylandfarms.com", leftX, y);
    y += FACT + 6;
  }

  if (!amazon) {
    if (!isWeight) {
      const showGerm = p.germPct != null && (p.belowStandard || p.overPound);
      if (showGerm) {
        if (p.belowStandard) {
          ctx.font = `bold 34px ${SERIF}`;
          ctx.fillText("BELOW STANDARD", leftX, y);
          y += 34;
        }
        ctx.font = `18px ${SERIF}`;
        ctx.fillText(`Germ ${p.germPct}%${p.germDate ? ` · Tested ${p.germDate}` : ""}`, leftX, y);
      }
    }

    const producer = `${p.shipperLine}${!isWeight && p.lot ? ` · Lot ${p.lot}` : ""}`;
    fitFont(ctx, producer, W - leftX - 20, 20, 13, (q) => `${q}px ${SERIF}`);
    ctx.fillText(producer, leftX, H - 14);

    const qc = document.createElement("canvas");
    await QRCode.toCanvas(qc, p.qrUrl, { margin: 1, width: qrSize * 2, errorCorrectionLevel: "M" });
    ctx.drawImage(qc, qrX, qrY, qrSize, qrSize);
  }
}
