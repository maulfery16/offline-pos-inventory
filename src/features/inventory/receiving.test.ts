import { describe, it, expect } from 'vitest';
import { roundMoney, toBaseQuantity, toBaseUnitCost } from './receiving';

describe('receiving unit conversion', () => {
  it('keeps base-unit quantity unchanged with factor 1', () => {
    expect(toBaseQuantity(5, 1)).toBe(5);
  });

  it('expands a carton of 24 into base units', () => {
    expect(toBaseQuantity(2, 24)).toBe(48);
  });

  it('converts a carton cost into base-unit cost', () => {
    expect(toBaseUnitCost(409500, 24)).toBe(17062.5);
  });

  it('rounds to 2 decimals', () => {
    expect(roundMoney(100 / 3)).toBe(33.33);
    expect(toBaseUnitCost(100, 3)).toBe(33.33);
  });

  it('does not change cost when receiving in the base unit', () => {
    expect(toBaseUnitCost(3500, 1)).toBe(3500);
  });
});
