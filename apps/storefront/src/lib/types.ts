export type Category = {
  id: string; // uuid
  name: string;
  slug: string;
  parentId: string | null;
  productCount: number;
};

export type Product = {
  id: string; // uuid
  sku: string;
  name: string;
  slug: string;
  priceCents: number;
  description: string; // raw HTML from Ecwid
  imageUrl: string | null;
  categoryIds: string[];
  enabled: boolean;
  inStock: boolean;
  // Parsed facets (best-effort from description until the Phase 3 enrichment pass).
  daysToMaturity: number | null;
  seedCount: number | null; // seeds in the packet (for per-seed value)
  organic: boolean;
  heat: HeatInfo | null;
  seoTitle: string | null;
  seoDescription: string | null;
};

export type NavGroup = { title: string; items: { name: string; slug: string }[] };

export type MaturityBucket = "early" | "mid" | "late";

export type HeatLevel = "mild" | "medium" | "hot" | "very_hot" | "superhot";
export type HeatInfo = { level: HeatLevel; shuLow: number; shuHigh: number };

export const HEAT_LEVELS: { key: HeatLevel; label: string }[] = [
  { key: "mild", label: "Mild" },
  { key: "medium", label: "Medium" },
  { key: "hot", label: "Hot" },
  { key: "very_hot", label: "Very hot" },
  { key: "superhot", label: "Superhot" },
];

/** Compact Scoville range, e.g. "30,000–50,000 SHU" or "under 500 SHU". */
export function formatSHU(h: HeatInfo): string {
  if (h.shuHigh <= 0) return "No heat";
  if (h.shuLow <= 0) return `under ${h.shuHigh.toLocaleString()} SHU`;
  return `${h.shuLow.toLocaleString()}–${h.shuHigh.toLocaleString()} SHU`;
}

export type ProductQuery = {
  maturity?: MaturityBucket[];
  organic?: boolean;
  heat?: HeatLevel[];
  sort?: "featured" | "price-asc" | "price-desc" | "name" | "maturity";
};
