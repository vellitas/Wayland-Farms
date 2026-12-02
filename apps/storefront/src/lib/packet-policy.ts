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
