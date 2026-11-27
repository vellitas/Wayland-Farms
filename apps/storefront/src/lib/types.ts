export type Category = {
  id: number;
  name: string;
  slug: string;
  parentId: number | null;
  productCount: number;
};

export type Product = {
  id: number;
  sku: string;
  name: string;
  slug: string;
  priceCents: number;
  description: string; // raw HTML from Ecwid
  imageUrl: string | null;
  categoryIds: number[];
  enabled: boolean;
  inStock: boolean;
  // Parsed facets (best-effort from description until the Phase 3 enrichment pass).
  daysToMaturity: number | null;
  organic: boolean;
};

export type MaturityBucket = "early" | "mid" | "late";

export type ProductQuery = {
  maturity?: MaturityBucket[];
  organic?: boolean;
  sort?: "featured" | "price-asc" | "price-desc" | "name" | "maturity";
};
