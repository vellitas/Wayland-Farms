/**
 * Canonical crop naming: one house format of "Crop: Variety" that we show on
 * labels and planting pages, so a variety reads the same everywhere instead of
 * "Chinese Five", "Chinese 5 Color Pepper", "Chinese Five Color, Pepper". The
 * important designations (F1, Hybrid, Untreated, Organic) are preserved.
 *
 *   canonicalCropName("Red Carolina Reaper Pepper", "Chile")  -> "Pepper: Carolina Reaper"
 *   canonicalCropName("Thai Basil",                 "Herbs")  -> "Herb: Thai Basil"
 *   canonicalCropName("Cosmos Sensation Mix",       "Flowers")-> "Flower: Cosmos Sensation Mix"
 */

// Primary category -> the crop word we lead the label with. Chiles are sold as
// "Pepper"; everything else uses its own (singularized) category name.
const CROP_PREFIX: Record<string, string> = {
  chile: "Pepper", chiles: "Pepper", pepper: "Pepper", peppers: "Pepper",
  tomato: "Tomato", tomatoes: "Tomato",
  tomatillo: "Tomatillo", tomatillos: "Tomatillo",
  eggplant: "Eggplant", eggplants: "Eggplant",
  bean: "Bean", beans: "Bean",
  pea: "Pea", peas: "Pea",
  corn: "Corn",
  squash: "Squash", gourd: "Gourd", gourds: "Gourd",
  melon: "Melon", melons: "Melon", cucumber: "Cucumber", cucumbers: "Cucumber",
  carrot: "Carrot", carrots: "Carrot", beet: "Beet", beets: "Beet",
  kale: "Kale", chard: "Chard", arugula: "Arugula", collard: "Collard", collards: "Collard",
  cabbage: "Cabbage", broccoli: "Broccoli", cauliflower: "Cauliflower", kohlrabi: "Kohlrabi",
  "brussels-sprouts": "Brussels Sprout", celery: "Celery", fennel: "Fennel", leek: "Leek",
  artichoke: "Artichoke",
  herb: "Herb", herbs: "Herb",
  flower: "Flower", flowers: "Flower", sunflower: "Sunflower", sunflowers: "Sunflower", prairie: "Flower",
};

// Designations we never drop; mapped to their canonical casing.
const KEEP = [
  { re: /\bf1\b/i, as: "F1" },
  { re: /\bhybrid\b/i, as: "Hybrid" },
  { re: /\buntreated\b/i, as: "Untreated" },
  { re: /\borganic\b/i, as: "Organic" },
];

/** The crop word for a primary category name/slug, e.g. "Chile" -> "Pepper". */
export function cropPrefix(categoryName: string | null | undefined): string | null {
  if (!categoryName) return null;
  const key = categoryName.toLowerCase().trim().replace(/\s+/g, "-");
  if (CROP_PREFIX[key]) return CROP_PREFIX[key];
  // Fall back to the category name, singularized (Flowers -> Flower, Beans -> Bean).
  const plain = categoryName.trim().replace(/s$/i, "");
  return plain || null;
}

/** "Crop: Variety" with designations preserved. */
export function canonicalCropName(rawName: string, categoryName: string | null | undefined): string {
  const prefix = cropPrefix(categoryName);
  let variety = (rawName ?? "").trim();

  // Capture designations present, then strip them so we can re-append cleanly.
  const designations: string[] = [];
  for (const k of KEEP) {
    if (k.re.test(variety)) {
      designations.push(k.as);
      variety = variety.replace(k.re, " ");
    }
  }

  // Drop "Seeds" and, if we have a prefix, the crop word wherever it sits
  // ("Red Carolina Reaper Pepper" / "Chinese Five Color, Pepper" -> variety only).
  variety = variety.replace(/\bseeds?\b/gi, " ");
  if (prefix) {
    const words = [prefix, ...Object.keys(CROP_PREFIX).filter((k) => CROP_PREFIX[k] === prefix)];
    for (const w of words) {
      variety = variety.replace(new RegExp(`\\b${w.replace(/[-\s]/g, "[-\\s]")}\\b`, "gi"), " ");
    }
  }
  variety = variety.replace(/\s*,\s*/g, " ").replace(/\s{2,}/g, " ").trim();

  if (designations.length) variety = `${variety} ${[...new Set(designations)].join(" ")}`.trim();
  if (!variety) variety = rawName.trim();

  return prefix ? `${prefix}: ${variety}` : variety;
}

/**
 * Canonical display name for a vendor offering, keyed on its crop field
 * ("pepper", "herb", ...) rather than a catalog category. Same house format, so
 * "Chinese Five-Color" reads the same whether it comes from a product or a vendor.
 */
export function normalizeVariety(variety: string, crop: string | null | undefined): string {
  return canonicalCropName(variety, crop ?? null);
}
