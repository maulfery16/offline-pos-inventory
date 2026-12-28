/**
 * Resolves branch-scoped pricing overrides, price tiers, and conversion costs.
 */

import { effectiveBasePrice } from '@/features/pos/priceResolver';

export interface ProductPricingSource {
  baseCost?: unknown;
  basePrice?: unknown;
  defaultPrice?: unknown;
  priceScheme?: string | null;
  margin?: unknown;
  autoUpdatePrice?: boolean | null;
}

export interface BranchPricingOverride {
  baseCost?: unknown;
  basePrice?: unknown;
  priceScheme?: string | null;
  margin?: unknown;
  autoUpdatePrice?: boolean | null;
}

/** Branch-specific price tiers win; otherwise fall back to global default tiers. */
export function selectPriceTiers<T extends { branchId?: string | null }>(
  tiers: readonly T[],
  branchId: string,
): T[] {
  const branchTiers = tiers.filter((tier) => tier.branchId === branchId);
  if (branchTiers.length > 0) return branchTiers;
  return tiers.filter((tier) => tier.branchId == null);
}

/** Resolve effective COGS/selling price for one branch with legacy fallback. */
export function resolveBranchPricing(
  product: ProductPricingSource,
  branchSetting?: BranchPricingOverride | null,
) {
  const baseCost =
    branchSetting?.baseCost !== undefined
      ? Number(branchSetting.baseCost)
      : Number(product.baseCost ?? 0);
  const basePrice =
    branchSetting?.basePrice !== undefined
      ? effectiveBasePrice(branchSetting.basePrice, product.defaultPrice)
      : effectiveBasePrice(product.basePrice, product.defaultPrice);
  return {
    baseCost,
    basePrice,
    defaultPrice: basePrice,
    priceScheme: branchSetting?.priceScheme ?? product.priceScheme ?? 'SINGLE',
    margin:
      branchSetting?.margin !== undefined
        ? Number(branchSetting.margin)
        : Number(product.margin ?? 0),
    autoUpdatePrice:
      branchSetting?.autoUpdatePrice ?? product.autoUpdatePrice ?? false,
  };
}

/**
 * Computes the unit cost for a conversion unit from its base cost and factor.
 *
 * @param baseCost - Cost per base unit.
 * @param conversionFactor - Base units per conversion unit.
 * @returns Converted unit cost.
 */
export function unitConversionCost(baseCost: number, conversionFactor: number): number {
  return Math.round(baseCost * conversionFactor * 100) / 100;
}
