import "server-only";
import Anthropic from "@anthropic-ai/sdk";

/**
 * AI-assisted vendor offering import. Admin pastes a vendor product/category page
 * (or a price list, or a URL we fetch), and Claude extracts every size/pack that
 * vendor sells for a variety, so the sourcing catalog fills by reviewing instead
 * of typing. Facts only: never invent a price, count, or weight. Normalization to
 * cost-per-1,000-seeds happens on our side (sourcing-math), not in the model.
 */

const client = new Anthropic();
const MODEL = "claude-opus-4-8";

export type ExtractedOffering = {
  variety: string;
  crop: string;
  packLabel: string;
  seedCount: string; // "" if not stated
  weightGrams: string; // "" if not stated
  seedsPerGram: string; // "" if not stated
  price: string; // USD, "" if not stated
  treated: boolean; // true only if explicitly treated
  organic: boolean;
  inStock: boolean; // false if that size is sold out
  url: string;
  note: string;
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    offerings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          variety: { type: "string" },
          crop: { type: "string" },
          packLabel: { type: "string" },
          seedCount: { type: "string" },
          weightGrams: { type: "string" },
          seedsPerGram: { type: "string" },
          price: { type: "string" },
          treated: { type: "boolean" },
          organic: { type: "boolean" },
          inStock: { type: "boolean" },
          url: { type: "string" },
          note: { type: "string" },
        },
        required: ["variety", "crop", "packLabel", "seedCount", "weightGrams", "seedsPerGram", "price", "treated", "organic", "inStock", "url", "note"],
      },
    },
  },
  required: ["offerings"],
} as const;

const SYSTEM = `You extract seed purchasing options from a vendor's web page or price list for Wayland Farms' sourcing catalog. Return one entry per distinct size/pack a vendor sells.

Rules:
- Facts ONLY from the supplied content. NEVER invent a price, seed count, weight, or variety. If a field is not stated, use an empty string "" (or false for the booleans).
- Extract EVERY size offered for each variety (e.g. packet, 1/2 oz, 1 oz, 1/4 lb). We care most about the larger/bulk sizes, but list them all; we flag packets ourselves.
- packLabel: the size exactly as listed ("1/2 oz", "100 seeds", "5 g", "1/4 lb").
- seedCount: digits only, if the listing states a seed count, else "".
- weightGrams: the weight in grams if the size is by weight (convert oz/lb to grams: 1 oz = 28.35 g, 1 lb = 453.6 g), else "".
- seedsPerGram: only if the page explicitly states seeds per gram or per ounce (convert per-oz to per-gram), else "".
- price: the USD price for that specific size, digits and decimal only, else "".
- crop: the crop type in lowercase ("pepper", "tomato", "corn", ...), inferred from the variety.
- treated: true ONLY if the listing explicitly says the seed is treated/fungicide-treated. Default false.
- organic: true only if the listing states organic.
- inStock: true if that specific size is available; false if the page marks that size sold out / out of stock / unavailable.
- url: the product URL if present in the content, else "".
- note: a short flag for anything uncertain or worth checking, else "".
- NEVER use em-dashes.`;

/** Strip HTML to readable text. */
function htmlToText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#\d+;/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 16000);
}

async function fetchText(url: string): Promise<string> {
  try {
    const res = await fetch(url, {
      headers: {
        "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
    });
    if (!res.ok) return "";
    return htmlToText(await res.text());
  } catch {
    return "";
  }
}

export async function extractOfferings(input: {
  vendorName: string;
  cropHint?: string;
  urls: string[];
  text: string;
}): Promise<{ offerings: ExtractedOffering[]; notes: string[] }> {
  const notes: string[] = [];
  const parts: string[] = [];
  const fetched = await Promise.all(input.urls.map(async (u) => ({ u, t: await fetchText(u) })));
  for (const f of fetched) {
    if (f.t.length > 150) parts.push(`=== Page: ${f.u} ===\n${f.t}`);
    else notes.push(`Could not fetch ${f.u} (the site may block bots). Paste the page text instead.`);
  }
  if (input.text.trim()) parts.push(`=== Pasted content ===\n${input.text.trim().slice(0, 16000)}`);
  if (parts.length === 0) throw new Error("Nothing to read. Paste the page text or provide a reachable URL.");

  const user = `Vendor: ${input.vendorName}${input.cropHint ? `\nLikely crop: ${input.cropHint}` : ""}

Extract all seed purchasing options from this content:

${parts.join("\n\n").slice(0, 30000)}`;

  const stream = client.messages.stream({
    model: MODEL,
    max_tokens: 6000,
    thinking: { type: "adaptive" },
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user }],
  });
  const resp = await stream.finalMessage();
  const block = resp.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("No offerings extracted.");
  const parsed = JSON.parse(block.text) as { offerings: ExtractedOffering[] };
  return { offerings: parsed.offerings ?? [], notes };
}
