import { describe, it, expect } from 'vitest';
import { effectiveBasePrice, resolveSellingPrice, type PriceTierRule } from '.././priceResolver';

const BASE_UNIT = 'unit-base';
const DUS_UNIT = 'unit-dus';
const GROUP_A = 'group-a';

const tier = (overrides: Partial<PriceTierRule>): PriceTierRule => ({
  unitId: BASE_UNIT,
  priceScheme: 'BY_UNIT',
  qtyFrom: null,
  qtyTo: null,
  customerGroupId: null,
  price: 1000,
  ...overrides,
});

const resolve = (input: {
  scheme: string;
  unitId?: string;
  quantity?: number;
  customerGroupId?: string | null;
  tiers?: PriceTierRule[];
}) =>
  resolveSellingPrice({
    scheme: input.scheme,
    basePrice: 5000,
    unitId: input.unitId ?? BASE_UNIT,
    quantity: input.quantity ?? 1,
    customerGroupId: input.customerGroupId ?? null,
    tiers: input.tiers ?? [],
  });

describe('resolveSellingPrice', () => {
  it('uses legacy defaultPrice when basePrice is still zero', () => {
    expect(effectiveBasePrice(0, 15000)).toBe(15000);
    expect(effectiveBasePrice('0', '15000')).toBe(15000);
    expect(effectiveBasePrice(12000, 15000)).toBe(12000);
    expect(effectiveBasePrice(0, 0)).toBe(0);
  });

  it('SINGLE always uses the base price', () => {
    expect(resolve({ scheme: 'SINGLE', tiers: [tier({ price: 999 })] })).toBe(5000);
  });

  it('BY_UNIT uses the matching unit tier and falls back to base price', () => {
    expect(
      resolve({ scheme: 'BY_UNIT', unitId: DUS_UNIT, tiers: [tier({ unitId: DUS_UNIT, price: 45000 })] }),
    ).toBe(45000);
    expect(resolve({ scheme: 'BY_UNIT', unitId: DUS_UNIT, tiers: [] })).toBe(5000);
  });

  it('BY_QTY picks the range containing qty, including upper bounds and open-ended ranges', () => {
    const tiers = [
      tier({ priceScheme: 'BY_QTY', qtyFrom: 1, qtyTo: 9, price: 5000 }),
      tier({ priceScheme: 'BY_QTY', qtyFrom: 10, qtyTo: null, price: 4500 }),
    ];
    expect(resolve({ scheme: 'BY_QTY', quantity: 9, tiers })).toBe(5000);
    expect(resolve({ scheme: 'BY_QTY', quantity: 10, tiers })).toBe(4500);
    expect(resolve({ scheme: 'BY_QTY', quantity: 999, tiers })).toBe(4500);
  });

  it('BY_QTY uses the base price when no range matches', () => {
    const tiers = [tier({ priceScheme: 'BY_QTY', qtyFrom: 10, qtyTo: 20, price: 4500 })];
    expect(resolve({ scheme: 'BY_QTY', quantity: 3, tiers })).toBe(5000);
  });

  it('BY_QTY evaluates qty in the line unit, not the base unit', () => {
    const tiers = [tier({ unitId: DUS_UNIT, priceScheme: 'BY_QTY', qtyFrom: 2, qtyTo: null, price: 44000 })];
    expect(resolve({ scheme: 'BY_QTY', unitId: DUS_UNIT, quantity: 2, tiers })).toBe(44000);
    expect(resolve({ scheme: 'BY_QTY', unitId: BASE_UNIT, quantity: 2, tiers })).toBe(5000);
  });

  it('BY_LEVEL uses the customer group tier and falls back to base price when missing or unmatched', () => {
    const tiers = [
      tier({ priceScheme: 'BY_LEVEL', customerGroupId: GROUP_A, price: 4000 }),
      tier({ priceScheme: 'BY_LEVEL', customerGroupId: 'group-b', price: 3500 }),
    ];
    expect(resolve({ scheme: 'BY_LEVEL', customerGroupId: GROUP_A, tiers })).toBe(4000);
    expect(resolve({ scheme: 'BY_LEVEL', customerGroupId: 'group-x', tiers })).toBe(5000);
    expect(resolve({ scheme: 'BY_LEVEL', customerGroupId: null, tiers })).toBe(5000);
  });
});
