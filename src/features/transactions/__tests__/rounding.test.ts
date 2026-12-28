import { describe, expect, it } from 'vitest';
import { isValidRoundingAmount } from '.././rounding';

describe('isValidRoundingAmount', () => {
  it('accepts zero or the nearest Rp100 adjustment', () => {
    expect(isValidRoundingAmount(1750, 0)).toBe(true);
    expect(isValidRoundingAmount(1750, 50)).toBe(true);
    expect(isValidRoundingAmount(1740, -40)).toBe(true);
    expect(isValidRoundingAmount(1700, 0)).toBe(true);
  });

  it('rejects arbitrary or wrong-direction rounding', () => {
    expect(isValidRoundingAmount(1750, -100)).toBe(false);
    expect(isValidRoundingAmount(1750, -50)).toBe(false);
    expect(isValidRoundingAmount(1750, 100)).toBe(false);
    expect(isValidRoundingAmount(0, 50)).toBe(false);
  });
});
