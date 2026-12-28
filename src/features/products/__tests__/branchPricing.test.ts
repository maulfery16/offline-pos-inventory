import { describe, expect, it } from 'vitest';
import {
  resolveBranchPricing,
  selectPriceTiers,
  unitConversionCost,
} from '.././branchPricing';

describe('branch pricing', () => {
  it('uses branch override before product defaults', () => {
    const product = { baseCost: 500, basePrice: 1000, defaultPrice: 1000, priceScheme: 'SINGLE', margin: 20 };
    const branch = { baseCost: 700, basePrice: 1300, priceScheme: 'BY_UNIT', margin: 30, autoUpdatePrice: true };
    expect(resolveBranchPricing(product, branch)).toEqual({
      baseCost: 700,
      basePrice: 1300,
      defaultPrice: 1300,
      priceScheme: 'BY_UNIT',
      margin: 30,
      autoUpdatePrice: true,
    });
  });

  it('falls back to legacy product pricing when branch has no row', () => {
    const legacy = { baseCost: 400, basePrice: 0, defaultPrice: 900, priceScheme: 'SINGLE', margin: 0 };
    expect(resolveBranchPricing(legacy, null)).toMatchObject({
      baseCost: 400,
      basePrice: 900,
      defaultPrice: 900,
    });
  });

  it('selects branch tiers and falls back to global tiers', () => {
    const tiers = [
      { id: 'global', branchId: null },
      { id: 'a', branchId: 'branch-a' },
      { id: 'b', branchId: 'branch-b' },
    ];
    expect(selectPriceTiers(tiers, 'branch-a').map((t) => t.id)).toEqual(['a']);
    expect(selectPriceTiers(tiers, 'branch-c').map((t) => t.id)).toEqual(['global']);
  });

  it('computes conversion cost from branch COGS', () => {
    expect(unitConversionCost(500, 12)).toBe(6000);
    expect(unitConversionCost(333.33, 3)).toBe(999.99);
  });
});
