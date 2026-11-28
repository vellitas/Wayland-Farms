/**
 * Fact-based, species/crop-level growing guidance (open horticultural knowledge).
 * Keyed by a canonical crop; category slugs/names resolve to one via ALIASES.
 * This enriches every PDP with accurate "how to grow" info without per-variety
 * data. Variety-specific detail (provenance, exact DTM) layers on top later.
 */
export type CropGuide = {
  crop: string;
  sun: string;
  startIndoors?: string;
  germTemp?: string;
  germDays?: string;
  spacing?: string;
  depth?: string;
  tips: string[];
};

export const CROP_GUIDES: Record<string, CropGuide> = {
  chile: {
    crop: "Chiles & Peppers",
    sun: "Full sun",
    startIndoors: "8 weeks before last frost",
    germTemp: "80–85°F",
    germDays: "7–21 days",
    spacing: "18–24 in",
    depth: "¼ in",
    tips: [
      "Peppers germinate slowly — bottom heat (80–85°F) speeds it up considerably.",
      "Transplant out only once nights stay above 55°F and soil is warm.",
      "Harvest green for milder flavor, or let ripen fully for maximum heat and sweetness.",
    ],
  },
  tomato: {
    crop: "Tomatoes",
    sun: "Full sun",
    startIndoors: "6 weeks before last frost",
    germTemp: "70–80°F",
    germDays: "5–10 days",
    spacing: "24–36 in",
    depth: "¼ in",
    tips: [
      "Bury transplants deep — roots form along the buried stem for a stronger plant.",
      "Stake or cage indeterminate varieties; water consistently to prevent cracking and blossom-end rot.",
    ],
  },
  tomatillo: {
    crop: "Tomatillos",
    sun: "Full sun",
    startIndoors: "6 weeks before last frost",
    germTemp: "70–80°F",
    germDays: "7–14 days",
    spacing: "24–36 in",
    depth: "¼ in",
    tips: [
      "Plant at least two — tomatillos need a second plant to set fruit.",
      "Harvest when the papery husk fills out and splits.",
    ],
  },
  eggplant: {
    crop: "Eggplant",
    sun: "Full sun",
    startIndoors: "8 weeks before last frost",
    germTemp: "80–90°F",
    germDays: "7–14 days",
    spacing: "18–24 in",
    depth: "¼ in",
    tips: ["Loves heat — wait for warm soil before transplanting.", "Harvest young for best texture."],
  },
  bean: {
    crop: "Beans",
    sun: "Full sun",
    startIndoors: "Direct sow after last frost",
    germTemp: "70–80°F",
    germDays: "7–10 days",
    spacing: "4–6 in",
    depth: "1 in",
    tips: [
      "Direct sow — beans dislike transplanting.",
      "A legume inoculant improves yield; pick pole beans often to keep them producing.",
    ],
  },
  pea: {
    crop: "Peas",
    sun: "Full sun to part shade",
    startIndoors: "Direct sow 4–6 weeks before last frost",
    germTemp: "40–75°F",
    germDays: "7–14 days",
    spacing: "2–3 in",
    depth: "1 in",
    tips: ["A cool-season crop — sow as soon as soil can be worked.", "Provide a trellis for climbing types."],
  },
  corn: {
    crop: "Corn",
    sun: "Full sun",
    startIndoors: "Direct sow after soil reaches 60°F",
    germDays: "7–10 days",
    spacing: "8–12 in",
    depth: "1–1½ in",
    tips: [
      "Plant in blocks of several short rows, not one long row, so it pollinates well.",
      "Corn is a heavy feeder — give it rich soil and steady water.",
    ],
  },
  cucurbit: {
    crop: "Squash, Melons & Cucumbers",
    sun: "Full sun",
    startIndoors: "3–4 weeks before last frost, or direct sow",
    germTemp: "70–90°F",
    germDays: "5–10 days",
    spacing: "18–36 in",
    depth: "1 in",
    tips: [
      "Warm soil is essential — these resent cold and root disturbance.",
      "Need pollinators; avoid spraying open flowers.",
    ],
  },
  brassica: {
    crop: "Brassicas",
    sun: "Full sun",
    startIndoors: "4–6 weeks before last frost",
    germTemp: "60–70°F",
    germDays: "5–10 days",
    spacing: "18–24 in",
    depth: "¼–½ in",
    tips: ["Cool-season crops — can be grown spring and fall.", "Keep evenly watered for tender heads and leaves."],
  },
  greens: {
    crop: "Leafy Greens",
    sun: "Full sun to part shade",
    startIndoors: "Direct sow or start 3–4 weeks early",
    germTemp: "50–70°F",
    germDays: "5–10 days",
    spacing: "6–12 in",
    depth: "¼ in",
    tips: ["Mostly cool-season — succession sow every 2–3 weeks for a steady supply.", "Harvest outer leaves to extend the plant."],
  },
  root: {
    crop: "Root Vegetables",
    sun: "Full sun",
    startIndoors: "Direct sow — roots dislike transplanting",
    germTemp: "45–75°F",
    germDays: "7–21 days",
    spacing: "2–4 in (thinned)",
    depth: "¼–½ in",
    tips: ["Keep soil moist and crust-free until seedlings emerge.", "Thin early so roots size up properly."],
  },
  leek: {
    crop: "Leeks & Onions",
    sun: "Full sun",
    startIndoors: "10–12 weeks before last frost",
    germTemp: "65–75°F",
    germDays: "7–14 days",
    spacing: "6 in",
    depth: "¼ in",
    tips: ["One of the earliest seeds to start indoors.", "Hill soil around leeks to blanch the white shanks."],
  },
  herb: {
    crop: "Herbs",
    sun: "Full sun (most)",
    startIndoors: "Varies by herb — many start 6 weeks early",
    germDays: "7–21 days",
    spacing: "8–12 in",
    depth: "¼ in",
    tips: ["Basil and tender herbs need warmth; hardy herbs tolerate cool soil.", "Pinch often to keep plants bushy and productive."],
  },
  flower: {
    crop: "Flowers",
    sun: "Full sun (most)",
    startIndoors: "Varies — many direct sow after frost",
    germDays: "7–21 days",
    spacing: "6–18 in",
    depth: "Varies by variety",
    tips: ["Deadhead spent blooms to keep flowers coming.", "Cut-flower types produce more the more you cut."],
  },
  celery: {
    crop: "Celery",
    sun: "Full sun to part shade",
    startIndoors: "10–12 weeks before last frost",
    germTemp: "70°F",
    germDays: "14–21 days",
    spacing: "8–10 in",
    depth: "⅛ in (needs light)",
    tips: ["Slow to start — sow seed shallowly as it needs light to germinate.", "Needs consistent moisture and rich soil."],
  },
};

// Category slug / name → canonical crop guide.
const ALIASES: Record<string, string> = {
  chile: "chile", pepper: "chile", peppers: "chile",
  tomato: "tomato", tomatoes: "tomato",
  tomatillo: "tomatillo",
  eggplant: "eggplant",
  beans: "bean", bean: "bean",
  peas: "pea", pea: "pea",
  corn: "corn",
  squash: "cucurbit", gourd: "cucurbit", melon: "cucurbit", cucumber: "cucurbit",
  broccoli: "brassica", cabbage: "brassica", cauliflower: "brassica",
  "brussels-sprouts": "brassica", kohlrabi: "brassica", collard: "brassica",
  kale: "greens", chard: "greens", arugula: "greens",
  "asian-mustard-greens": "greens", "leafy-vegetables": "greens", lettuce: "greens",
  "root-vegetables": "root", beet: "root", carrot: "root",
  leek: "leek", fennel: "leek", artichoke: "herb",
  herbs: "herb", herb: "herb",
  flowers: "flower", sunflowers: "flower", prairie: "flower",
  celery: "celery",
};

/** Resolve the best crop guide from a product's category slugs/names. */
export function resolveCropGuide(slugsOrNames: string[]): CropGuide | undefined {
  for (const raw of slugsOrNames) {
    const key = raw.toLowerCase().trim().replace(/\s+/g, "-");
    const canonical = ALIASES[key];
    if (canonical && CROP_GUIDES[canonical]) return CROP_GUIDES[canonical];
  }
  return undefined;
}
