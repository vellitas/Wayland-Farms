/**
 * Schedule F expense buckets, shared by the receipt parser (server) and the admin
 * UI (client), so keep this module free of server-only imports. Labels name the
 * IRS Schedule F line each bucket rolls up to.
 */
export const SCHEDULE_F_CATEGORIES = [
  "resale_items", "seeds_plants", "supplies", "freight", "chemicals", "fertilizers",
  "repairs", "storage", "utilities", "rent_lease", "insurance", "taxes_licenses",
  "car_truck", "fuel", "other",
] as const;
export type ScheduleFCategory = (typeof SCHEDULE_F_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<ScheduleFCategory, string> = {
  resale_items: "Seed/goods for resale (1b)",
  seeds_plants: "Seeds & plants (26)",
  supplies: "Supplies (28)",
  freight: "Freight & shipping (18)",
  chemicals: "Chemicals (11)",
  fertilizers: "Fertilizers & lime (17)",
  repairs: "Repairs & maintenance (25)",
  storage: "Storage & warehousing (27)",
  utilities: "Utilities (30)",
  rent_lease: "Rent / lease (24)",
  insurance: "Insurance (20)",
  taxes_licenses: "Taxes & licenses (29)",
  car_truck: "Car & truck (10)",
  fuel: "Gasoline, fuel, oil (19)",
  other: "Other expenses (32)",
};

/** IRS Schedule F line number each bucket maps to (for the tax report). */
export const CATEGORY_LINE: Record<ScheduleFCategory, string> = {
  resale_items: "Part I, 1b", seeds_plants: "26", supplies: "28", freight: "18",
  chemicals: "11", fertilizers: "17", repairs: "25", storage: "27", utilities: "30",
  rent_lease: "24", insurance: "20", taxes_licenses: "29", car_truck: "10", fuel: "19", other: "32",
};
