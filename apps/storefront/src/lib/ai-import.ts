import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { ProductInput } from "@/app/admin/actions";

/**
 * AI-assisted product import.
 *
 * Admin pastes supplier product-page URLs (High Mowing, Seed Savers, True Leaf,
 * Sandia) and/or raw pasted page text. We fetch what we can, strip it to text,
 * pull candidate product photos, and hand it to Claude, which extracts the
 * structured seed facts AND rewrites the listing in Wayland Farms' premium,
 * fact-based voice, returning JSON that maps onto the Add-Product form.
 *
 * Guardrails baked into the prompt: no invented facts (owner has flagged false
 * claims before), leave unknown fields blank, premium/authoritative positioning.
 */

const client = new Anthropic(); // reads ANTHROPIC_API_KEY from env

const MODEL = "claude-opus-4-8";

/** Map a supplier domain → our canonical supplier label (see lib/suppliers.ts). */
function supplierFromUrl(url: string): string {
  const h = url.toLowerCase();
  if (h.includes("highmowing")) return "High Mowing";
  if (h.includes("seedsavers")) return "Seed Savers";
  if (h.includes("trueleaf")) return "True Leaf";
  if (h.includes("sandia")) return "Sandia Seed";
  return "";
}

type FetchedSource = {
  url: string;
  ok: boolean;
  status?: number;
  text: string;
  images: string[];
};

/** Resolve a possibly-relative asset URL against its page. */
function absolutize(src: string, base: string): string | null {
  try {
    return new URL(src, base).toString();
  } catch {
    return null;
  }
}

/** Pull candidate product photos: og:image + large <img> sources, deduped. */
function extractImages(html: string, base: string): string[] {
  const out = new Set<string>();
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/gi) ?? [];
  for (const tag of og) {
    const m = tag.match(/content=["']([^"']+)["']/i);
    const abs = m?.[1] ? absolutize(m[1], base) : null;
    if (abs) out.add(abs);
  }
  // Product gallery <img> tags, prefer ones that look like real photos (jpg/png/webp).
  const imgs = html.match(/<img[^>]+(?:src|data-src)=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/gi) ?? [];
  for (const tag of imgs) {
    const m = tag.match(/(?:src|data-src)=["']([^"']+)["']/i);
    const raw = m?.[1] ?? "";
    if (/sprite|logo|icon|placeholder|thumb|swatch|flag|payment|badge/i.test(raw)) continue;
    const abs = absolutize(raw, base);
    if (abs && abs.startsWith("http")) out.add(abs);
  }
  return [...out].slice(0, 10);
}

/** Strip a page to readable text, dropping scripts/styles/markup. */
function htmlToText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#\d+;/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 14000); // cap per-source tokens
}

async function fetchSource(url: string): Promise<FetchedSource> {
  try {
    const res = await fetch(url, {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
    });
    if (!res.ok) return { url, ok: false, status: res.status, text: "", images: [] };
    const html = await res.text();
    return { url, ok: true, text: htmlToText(html), images: extractImages(html, url) };
  } catch {
    return { url, ok: false, text: "", images: [] };
  }
}

const SYSTEM_PROMPT = `You are the catalog editor for Wayland Farms (brand name "Wayland Chiles"), a premium, authoritative seed company. You turn raw supplier product-page content into polished, accurate listings for our store.

POSITIONING
- Premium and authoritative, NOT lowest-price. We sell quality and expertise.
- Editorial-botanical voice: warm, knowledgeable, confident, concise. Never hype or salesy ("amazing!!", "best ever"). Write like a seasoned grower who respects the reader.
- NEVER use em-dashes (the "—" character). Use commas, colons, semicolons, parentheses, or separate sentences instead.

ACCURACY (hard rules)
- Use ONLY facts present in the supplied source content. NEVER invent days to maturity, spacing, zones, latin names, flavor, heat level, or provenance.
- If a fact is not in the source, leave that field as an empty string "". Do not guess.
- You may rephrase, enrich, and organize facts into better prose, but every claim must trace to the source.
- Do not mention the supplier, competitor brand names, prices, shipping, or "organic" certification claims unless clearly stated in the source.

OUTPUT FIELDS
- name: clean product name (variety + crop, title case). Strip supplier SKUs/codes.
- latinName: botanical name if present, else "".
- shortDescription: 1 crisp sentence (<=160 chars) for listings and meta.
- description: rich HTML (use <p>, and <ul><li> for a short "Growing" list). 2–4 short paragraphs. Weave in spacing, germination, sun, days to maturity, and provenance ONLY where the source provides them. No <h1>; a <p><strong>Growing</strong></p> lead-in for the list is fine.
- daysToMaturity: integer as a string (e.g. "75"), else "".
- sun: one of "", "full_sun", "part_sun", "part_shade", "full_shade".
- spacing: plant/row spacing text if present, else "".
- germination: germination notes (temp/days) if present, else "".
- provenance: origin/history/heirloom notes if present, else "".
- hardinessZones: e.g. "3-9" if present, else "".
- seoTitle: <=60 chars, compelling, includes the variety name.
- seoDescription: <=155 chars, benefit-led, fact-based.
- suggestedSlug: lowercase, hyphenated, SEO-friendly (e.g. "jimmy-nardello-sweet-pepper").
- notes: array of short strings flagging anything uncertain, missing, or that the editor should verify. Empty array if nothing.

The spacing/germination/provenance facts should ALSO be reflected inside the description HTML where natural, the discrete fields are for the editor's reference.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    name: { type: "string" },
    latinName: { type: "string" },
    shortDescription: { type: "string" },
    description: { type: "string" },
    daysToMaturity: { type: "string" },
    sun: { type: "string", enum: ["", "full_sun", "part_sun", "part_shade", "full_shade"] },
    spacing: { type: "string" },
    germination: { type: "string" },
    provenance: { type: "string" },
    hardinessZones: { type: "string" },
    seoTitle: { type: "string" },
    seoDescription: { type: "string" },
    suggestedSlug: { type: "string" },
    notes: { type: "array", items: { type: "string" } },
  },
  required: [
    "name", "latinName", "shortDescription", "description", "daysToMaturity",
    "sun", "spacing", "germination", "provenance", "hardinessZones",
    "seoTitle", "seoDescription", "suggestedSlug", "notes",
  ],
} as const;

type Extracted = {
  name: string;
  latinName: string;
  shortDescription: string;
  description: string;
  daysToMaturity: string;
  sun: string;
  spacing: string;
  germination: string;
  provenance: string;
  hardinessZones: string;
  seoTitle: string;
  seoDescription: string;
  suggestedSlug: string;
  notes: string[];
};

export type ImportResult = {
  draft: ProductInput;
  images: string[];
  notes: string[];
};

export type ImportArgs = {
  urls: string[];
  text: string;
  licensed: boolean;
  base: ProductInput;
};

export async function runImport({ urls, text, licensed, base }: ImportArgs): Promise<ImportResult> {
  const cleanUrls = urls.map((u) => u.trim()).filter(Boolean);
  const notes: string[] = [];

  const fetched = await Promise.all(cleanUrls.map(fetchSource));
  const parts: string[] = [];

  for (const f of fetched) {
    if (f.ok && f.text.length > 200) {
      parts.push(`=== Source: ${f.url} ===\n${f.text}`);
    } else {
      notes.push(
        `Couldn't fetch ${f.url}${f.status ? ` (HTTP ${f.status})` : ""}, paste that page's text into the box instead.`,
      );
    }
  }
  if (text.trim()) parts.push(`=== Pasted content ===\n${text.trim()}`);

  if (parts.length === 0) {
    throw new Error("No usable content. Add a fetchable URL or paste page text.");
  }

  // Candidate photos only surface when the admin asserts a license (checkbox).
  const foundImages = [...new Set(fetched.flatMap((f) => f.images))];
  const images = licensed ? foundImages.slice(0, 8) : [];
  if (foundImages.length > 0 && !licensed) {
    notes.push(`${foundImages.length} photo(s) found, check the license box to use them.`);
  }

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 4096,
    thinking: { type: "adaptive" },
    output_config: {
      effort: "medium",
      format: { type: "json_schema", schema: SCHEMA },
    },
    system: [
      { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
    ],
    messages: [
      {
        role: "user",
        content:
          "Extract and rewrite a Wayland Farms seed listing from the supplier content below. Follow every accuracy rule, leave unknown fields blank.\n\n" +
          parts.join("\n\n"),
      },
    ],
  });

  const block = response.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("AI returned no structured output.");
  const ex = JSON.parse(block.text) as Extracted;

  const supplier = cleanUrls.map(supplierFromUrl).find(Boolean) ?? base.supplier;

  const draft: ProductInput = {
    ...base,
    name: ex.name || base.name,
    slug: ex.suggestedSlug || base.slug,
    supplier,
    shortDescription: ex.shortDescription,
    description: ex.description,
    daysToMaturity: ex.daysToMaturity,
    sun: ex.sun,
    latinName: ex.latinName,
    hardinessZones: ex.hardinessZones,
    seoTitle: ex.seoTitle,
    seoDescription: ex.seoDescription,
    imageUrl: images[0] ?? base.imageUrl,
  };

  return { draft, images, notes: [...notes, ...ex.notes] };
}
