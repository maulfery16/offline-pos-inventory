import { describe, it, expect } from 'vitest';
import { marginFromSellingPrice, sellingPriceFromMargin } from '.././pricing';

describe('pricing helpers (iPos-style margin on cost)', () => {
  it('computes selling price from cost + margin', () => {
    expect(sellingPriceFromMargin(17000, 15)).toBe(19550);
  });

  it('rounds the computed price to 2 decimals', () => {
    expect(sellingPriceFromMargin(17062.5, 15)).toBe(19621.88);
  });

  it('computes margin from price + cost', () => {
    expect(marginFromSellingPrice(19550, 17000)).toBe(15);
  });

  it('returns 0 margin when cost is 0', () => {
    expect(marginFromSellingPrice(5000, 0)).toBe(0);
    expect(sellingPriceFromMargin(0, 20)).toBe(0);
  });

  it('supports margin above 100%', () => {
    expect(sellingPriceFromMargin(1000, 250)).toBe(3500);
  });
});
