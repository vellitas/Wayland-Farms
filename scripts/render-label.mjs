/**
 * Dev tool: render the DK-1209 label to a PNG with a headless Chromium (Playwright), so a
 * pixel-preview always matches the admin label studio. Uses the SAME shared draw code
 * (apps/storefront/src/lib/label-canvas.ts), bundled on the fly with esbuild.
 *
 *   node scripts/render-label.mjs [params.json] [out.png]
 *
 * With no params file it renders the Florida Wildflower Honey preset. params.json is a
 * LabelParams object (see label-canvas.ts).
 */
import { chromium } from "playwright";
import esbuild from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const LIB = join(ROOT, "apps/storefront/src/lib/label-canvas.ts");

const HONEY = {
  mode: "fbm", name: "Honey: Florida Wildflower", canonicalName: "Honey: Florida Wildflower",
  measureKind: "weight", seeds: 10, netWeight: 16, weightUnit: "oz",
  origin: "Product of USA", year: 2027, organic: false, fnsku: "",
  qrUrl: "https://waylandfarms.com/product/florida-wildflower-honey",
  shipperLine: "Wayland Chiles LLC · Loxahatchee, FL",
  germPct: null, germDate: null, lot: null, belowStandard: false, overPound: false,
};

const paramsArg = process.argv[2];
const out = resolve(process.argv[3] || "/tmp/label-preview.png");
const params = paramsArg ? JSON.parse(readFileSync(paramsArg, "utf8")) : HONEY;

// Bundle an entry that imports the shared draw code + qrcode + bwip-js for the browser.
const entry = `
import QRCode from "qrcode";
import * as bwip from "bwip-js";
import { drawLabel, W, H } from ${JSON.stringify(LIB)};
window.__render = async (p) => {
  const c = document.getElementById("c");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  await drawLabel(ctx, { QRCode, bwip }, p);
  return c.toDataURL("image/png");
};
`;

const built = await esbuild.build({
  // qrcode/bwip-js live under the storefront app in this pnpm workspace.
  stdin: { contents: entry, resolveDir: join(ROOT, "apps/storefront"), loader: "js" },
  bundle: true, format: "iife", platform: "browser", write: false, logLevel: "error",
});
const bundleJs = built.outputFiles[0].text;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.setContent(
    `<!doctype html><html><head><meta charset="utf-8"></head>` +
    `<body style="margin:0;background:#fff"><canvas id="c"></canvas></body></html>`,
    { waitUntil: "load" },
  );
  await page.addScriptTag({ content: bundleJs });
  const dataUrl = await page.evaluate((p) => window.__render(p), params);
  writeFileSync(out, Buffer.from(dataUrl.split(",")[1], "base64"));
  console.log(`rendered -> ${out}`);
} finally {
  await browser.close();
}
