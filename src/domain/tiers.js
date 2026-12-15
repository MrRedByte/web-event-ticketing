/**
 * Membership tiers.
 * A tier changes the price multiplier and how many seats one reservation may hold.
 * The tier is chosen at registration; it is not a privilege/role.
 */
export const TIERS = Object.freeze({
  VIP: Object.freeze({ label: 'VIP', multiplier: 1.5, maxSeats: 6 }),
  REGULAR: Object.freeze({ label: 'Regular', multiplier: 1, maxSeats: 4 }),
  REDUCED: Object.freeze({ label: 'Reduced', multiplier: 0.5, maxSeats: 2 }),
});

export const TIER_IDS = Object.freeze(Object.keys(TIERS));

export function tierConfig(tier) {
  const found = TIERS[tier];
  if (!found) throw new Error(`Unknown membership tier: ${tier}`);
  return found;
}

/** Price in integer minor units (bani). Rounding is explicit and deterministic. */
export function tierPrice(basePrice, tier) {
  return Math.round(basePrice * tierConfig(tier).multiplier);
}

export function maxSeatsForTier(tier) {
  return tierConfig(tier).maxSeats;
}
