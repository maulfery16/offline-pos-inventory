/**
 * Resolusi harga jual di kasir.
 * Aturan sama dengan design: SINGLE/BY_UNIT/BY_QTY/BY_LEVEL, fallback ke harga dasar.
 */
export interface PriceTierRule {
  unitId: string;
  priceScheme: string;
  qtyFrom: number | null;
  qtyTo: number | null;
  customerGroupId: string | null;
  price: number;
}

/** Harga dasar efektif: data lama hanya punya defaultPrice, basePrice masih 0. */
export function effectiveBasePrice(basePrice: unknown, defaultPrice?: unknown): number {
  const primary = Number(basePrice);
  if (Number.isFinite(primary) && primary > 0) return primary;
  const fallback = Number(defaultPrice);
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
}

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
