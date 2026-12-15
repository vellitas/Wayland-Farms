/**
 * Federal vegetable-seed germination standards (7 CFR 201.31), as the minimum % a lot
 * must meet. A lot below its standard must carry germ %, test month/year, and "Below
 * Standard" on the packet; a lot at/above standard in a <=1 lb packet may omit them.
 * Species keyword matches our speciesOf() output. Herbs/flowers aren't covered here
 * (separate rules), so they return null and we simply don't make a below-standard claim.
 */
export const VEG_GERM_STANDARD: Record<string, number> = {
  bean: 70, pea: 75, pepper: 55, tomato: 75, tomatillo: 60, eggplant: 60,
  lettuce: 80, cucumber: 80, squash: 75, pumpkin: 75, gourd: 75, melon: 75, watermelon: 70,
  corn: 75, carrot: 55, beet: 65, chard: 65, radish: 75, onion: 70, leek: 60,
  kale: 75, broccoli: 75, cabbage: 75, cauliflower: 75, "brussels sprouts": 70, kohlrabi: 75,
  collard: 80, mustard: 75, arugula: 70, spinach: 60, okra: 50, celery: 55, turnip: 80,
  parsnip: 60, endive: 70, kale_rape: 80, rutabaga: 75,
};

export function vegGermStandard(species: string | null | undefined): number | null {
  if (!species) return null;
  return VEG_GERM_STANDARD[species.toLowerCase()] ?? null;
}

/** True only when we KNOW the lot is below its federal standard (both figures present). */
export function isBelowStandard(species: string | null | undefined, germPct: number | null | undefined): boolean {
  const std = vegGermStandard(species);
  return std != null && germPct != null && germPct < std;
}
