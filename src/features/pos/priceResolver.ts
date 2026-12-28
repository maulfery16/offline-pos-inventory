/**
 * Selling-price resolution at POS.
 * Same rules as design: SINGLE/BY_UNIT/BY_QTY/BY_LEVEL, fallback to base price.
 */
export interface PriceTierRule {
  unitId: string;
  priceScheme: string;
  qtyFrom: number | null;
  qtyTo: number | null;
  customerGroupId: string | null;
  price: number;
}

/** Effective base price: legacy data only has defaultPrice, basePrice is still 0. */
export function effectiveBasePrice(basePrice: unknown, defaultPrice?: unknown): number {
  const primary = Number(basePrice);
  if (Number.isFinite(primary) && primary > 0) return primary;
  const fallback = Number(defaultPrice);
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
}

/**
 * Resolves the POS selling price for a scheme using unit, quantity, or customer-level tiers with base-price fallback.
 *
 * @param input - Scheme, base price, selling unit, quantity, customer group, and price tiers.
 * @returns Resolved unit selling price.
 */
export function resolveSellingPrice(input: {
  scheme: string;
  basePrice: number;
  unitId: string;
  quantity: number;
  customerGroupId: string | null;
  tiers: PriceTierRule[];
}): number {
  const { scheme, basePrice, unitId, quantity, customerGroupId, tiers } = input;
  if (scheme === 'SINGLE') return basePrice;

  const forUnit = tiers.filter((t) => t.unitId === unitId);

  if (scheme === 'BY_UNIT') {
    return forUnit[0]?.price ?? basePrice;
  }

  if (scheme === 'BY_QTY') {
    const tier = forUnit.find(
      (t) =>
        t.qtyFrom != null &&
        quantity >= t.qtyFrom &&
        (t.qtyTo == null || quantity <= t.qtyTo),
    );
    return tier?.price ?? basePrice;
  }

  if (scheme === 'BY_LEVEL') {
    const tier = customerGroupId
      ? forUnit.find((t) => t.customerGroupId === customerGroupId)
      : undefined;
    return tier?.price ?? basePrice;
  }

  return basePrice;
}
