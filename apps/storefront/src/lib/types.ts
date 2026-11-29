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
  organic: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
};

export type MaturityBucket = "early" | "mid" | "late";

export type ProductQuery = {
  maturity?: MaturityBucket[];
  organic?: boolean;
  sort?: "featured" | "price-asc" | "price-desc" | "name" | "maturity";
};
