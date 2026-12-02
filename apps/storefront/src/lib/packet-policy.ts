/**
 * Cost-aware packet sizing. The premium seed houses ship 10 seeds of expensive
 * F1 hybrids and superhots because the seed itself costs $0.15-0.50 each, and
 * padding those packets would destroy margin for no competitive gain. But where
 * we buy cheap open-pollinated seed in bulk (pennies per seed), a larger packet
 * is nearly free to us and is a concrete value edge over the 10-seed competitors.
 *
 * So the recommended count is driven by the bulk cost PER SEED: a fixed seed-cost
 * budget per packet divided by cost-per-seed, floored at the premium norm of 10
 * and capped at 35, rounded to tidy tiers. Cheap seed maxes out; expensive seed
 * floors to 10. (Organic seed, being pricier, naturally lands lower than its
 * non-organic twin, matching what Seed Savers does: ~20 organic, 25-35 not.)
 */

export const PACKET_SEED_BUDGET_CENTS = 50; // target seed cost per packet
export const PACKET_MIN_SEEDS = 10; // never undercut the premium-house norm
export const PACKET_MAX_SEEDS = 35; // generous but not wasteful
const TIERS = [10, 15, 20, 25, 30, 35];

/** Recommended seeds per packet given the bulk cost per 1,000 seeds (cents). */
export function recommendedPacketSeeds(costPer1000Cents: number | null): number | null {
  if (!costPer1000Cents || costPer1000Cents <= 0) return null;
  const costPerSeedCents = costPer1000Cents / 1000;
  const raw = PACKET_SEED_BUDGET_CENTS / costPerSeedCents;
  let rec = PACKET_MIN_SEEDS;
  for (const t of TIERS) if (raw >= t) rec = t;
  return Math.max(PACKET_MIN_SEEDS, Math.min(PACKET_MAX_SEEDS, rec));
}

/** COGS (cents) of a packet of N seeds at a given bulk cost per 1,000. */
export function packetSeedCostCents(costPer1000Cents: number, seeds: number): number {
  return Math.round((costPer1000Cents * seeds) / 1000);
}

/**
 * Big seeds (beans, corn, squash, peas, cucurbits, sunflower) are sold and packed
 * BY WEIGHT, not count: counting is slow and the industry packs them by the ounce.
 * Small seeds (pepper, tomato, herbs, most flowers) are packed by count, and the
 * owner weighs a known count once and records it, so we also surface the target
 * weight for the recommended count to support weigh-to-pack. The exact by-weight
 * packet size for big seeds is an industry-standard question still being watched,
 * so we flag "by weight" rather than hard-code an ounce figure.
 */
export const LARGE_SEED_SPECIES = new Set([
  "bean", "pea", "sweet pea", "hyacinth bean", "corn", "squash", "pumpkin", "gourd",
  "cucumber", "melon", "watermelon", "okra", "sunflower", "nasturtium", "castor",
]);

// Rough seeds-per-gram by species, for estimating the weigh-to-pack weight of a
// small-seed packet. Estimates; the owner's recorded actual weight is authoritative.
export const SPECIES_SEEDS_PER_GRAM: Record<string, number> = {
  pepper: 130, tomato: 300, tomatillo: 600, eggplant: 250, basil: 600, lettuce: 800,
  carrot: 800, onion: 250, beet: 55, radish: 90, celery: 2500, celeriac: 2500,
  arugula: 550, spinach: 90, kale: 300, broccoli: 350, cabbage: 300,
  marigold: 300, zinnia: 150, cosmos: 200, poppy: 10000, calendula: 100, aster: 500,
  celosia: 1400, amaranth: 1500, columbine: 500, pansy: 800, viola: 800, snapdragon: 6000,
  sage: 170, thyme: 3000, oregano: 8000, parsley: 600, dill: 800, cilantro: 80,
  coriander: 80, rosemary: 900, stevia: 3000, lavender: 900, fennel: 200, mint: 15000,
  chamomile: 10000, anise: 220, marjoram: 10000, chive: 550, cumin: 300, borage: 60,
};

export type PacketRec =
  | { mode: "count"; seeds: number; weightGrams: number | null }
  | { mode: "weight" };

/** Recommend how to pack a variety: by count (small seeds) with a target weigh-to-pack
 *  weight, or by weight (large seeds). `species` is the lowercase species keyword. */
export function recommendedPacket(costPer1000Cents: number | null, species: string | null): PacketRec | null {
  if (!costPer1000Cents || costPer1000Cents <= 0) return null;
  if (species && LARGE_SEED_SPECIES.has(species)) return { mode: "weight" };
  const seeds = recommendedPacketSeeds(costPer1000Cents);
  if (seeds == null) return null;
  const spg = species ? SPECIES_SEEDS_PER_GRAM[species] : undefined;
  const weightGrams = spg && spg > 0 ? Math.round((seeds / spg) * 1000) / 1000 : null;
  return { mode: "count", seeds, weightGrams };
}
