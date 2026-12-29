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

/** Net-contents line for weight-based items (honey, powder). */
function netContents(value: number, unit: "oz" | "g"): string {
  return `Net wt ${value} ${unit}`;
}

export async function drawLabel(ctx: CanvasRenderingContext2D, deps: LabelDeps, p: LabelParams): Promise<void> {
  const { QRCode, bwip } = deps;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#000000";
  ctx.textBaseline = "alphabetic";

  const amazon = p.mode === "amazon";
  const isWeight = p.measureKind === "weight";
  // Tight margins all round (< 1/16"); the QR sits flush to the top and right margins.
  const MARGIN = 12;            // balanced top / bottom / left margin
  const leftX = MARGIN;
  const qrSize = 214;
  const qrX = W - 5 - qrSize;   // narrow right margin: QR sits near the right edge
  const qrY = MARGIN;
  const maxTextW = amazon ? W - leftX - MARGIN : qrX - 14 - leftX;

  let topY = MARGIN;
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

  // Hero product name, tidy facts block, producer line, QR top-right. Seed packets get a
  // small brand eyebrow above the title; food labels (honey, powder) omit it.
  ctx.textAlign = "left";
  if (!amazon && !isWeight) {
    ctx.font = `bold 22px ${SERIF}`;
    ctx.fillText(BRAND, leftX, topY + 20);
    topY += 28;
  }

  const titleTop = topY;
  const { px, lines } = layoutTitle(ctx, p.name || p.canonicalName, maxTextW, amazon ? 30 : 42, 22);
  ctx.font = `bold ${px}px ${SERIF}`;
  lines.forEach((ln, i) => ctx.fillText(ln, leftX, titleTop + px + i * (px + 4)));
  const titleBottom = titleTop + px + (lines.length - 1) * (px + 4);

  const measure = isWeight ? netContents(p.netWeight, p.weightUnit) : `${p.seeds} seeds`;

  if (amazon) {
    // Lean FBA scan label: a single facts line, no QR / website / producer.
    const facts = [measure, p.origin.trim(), `Packed for ${p.year}`, p.organic ? "Organic" : "", "New"].filter(Boolean).join(" · ");
    fitFont(ctx, facts, maxTextW, 24, 12, (q) => `${q}px ${SERIF}`);
    ctx.fillText(facts, leftX, titleBottom + 30);
    return;
  }

  // Info lines in the P-touch order: measure + pack year, origin, (seed extras), producer.
  const info: string[] = [`${measure} · Packed for ${p.year}`];
  if (p.origin.trim()) info.push(p.origin.trim());
  if (!isWeight && p.organic) info.push("Organic");
  if (!isWeight && p.germPct != null && (p.belowStandard || p.overPound)) {
    if (p.belowStandard) info.push("BELOW STANDARD");
    info.push(`Germ ${p.germPct}%${p.germDate ? ` · Tested ${p.germDate}` : ""}`);
  }
  info.push(`${p.shipperLine}${!isWeight && p.lot ? ` · Lot ${p.lot}` : ""}`);

  // Website: bold, centered, along the bottom. The DK-1209 trims a few mm at the trailing
  // edge, so keep a real bottom margin (~26px) below the text, not just the descender.
  const webPx = fitFont(ctx, "waylandfarms.com", W - 2 * MARGIN, 32, 18, (q) => `bold ${q}px ${SERIF}`);
  const BOTTOM_SAFE = 26;
  const webBaseline = H - BOTTOM_SAFE - Math.round(webPx * 0.22);
  const qrBottom = qrY + qrSize;

  // Distribute the info lines evenly between the title and the website to fill the label.
  const spanTop = titleBottom + 12;
  const spanBottom = webBaseline - webPx - 16;
  const step = (spanBottom - spanTop) / info.length;
  info.forEach((line, i) => {
    const baseline = spanTop + step * (i + 0.85);
    // A line sitting below the QR can use the full width; otherwise stay left of the QR.
    const lineMaxW = baseline - 26 > qrBottom ? W - leftX - MARGIN : maxTextW;
    const big = line === "BELOW STANDARD";
    fitFont(ctx, line, lineMaxW, big ? 32 : 27, 13, (q) => `${big ? "bold " : ""}${q}px ${SERIF}`);
    ctx.fillText(line, leftX, baseline);
  });

  // Centered website along the bottom.
  ctx.textAlign = "center";
  ctx.font = `bold ${webPx}px ${SERIF}`;
  ctx.fillText("waylandfarms.com", W / 2, webBaseline);
  ctx.textAlign = "left";

  // QR top-right, flush to the top and (narrow) right margins.
  const qc = document.createElement("canvas");
  await QRCode.toCanvas(qc, p.qrUrl, { margin: 1, width: qrSize * 2, errorCorrectionLevel: "M" });
  ctx.drawImage(qc, qrX, qrY, qrSize, qrSize);
}
