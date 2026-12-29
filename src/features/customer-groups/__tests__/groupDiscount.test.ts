import { describe, expect, it } from 'vitest';
import { calculateGroupDiscount } from '../lib/calculateDiscount';

describe('calculateGroupDiscount', () => {
  it('applies PER_FAKTUR once to the whole subtotal', () => {
    expect(
      calculateGroupDiscount([{ subtotal: 333 }, { subtotal: 333 }], 10, 'PER_FAKTUR'),
    ).toBe(67);
  });

  it('applies PER_ITEM per line before summing', () => {
    expect(
      calculateGroupDiscount([{ subtotal: 333 }, { subtotal: 333 }], 10, 'PER_ITEM'),
    ).toBe(66);
  });

  it('defaults to PER_FAKTUR when discount type is missing and returns 0 for no discount', () => {
    expect(calculateGroupDiscount([{ subtotal: 333 }, { subtotal: 333 }], 10, null)).toBe(67);
    expect(calculateGroupDiscount([{ subtotal: 1000 }], 0, 'PER_ITEM')).toBe(0);
  });
});
