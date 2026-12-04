/** Feature: master-pelanggan, Task 3.3 */

import { describe, it, expect } from 'vitest';
import { generateNextCode } from '../handlers';

describe('generateNextCode', () => {
  it('empty set → "PL0001"', () => {
    expect(generateNextCode([])).toBe('PL0001');
  });

  it('"PL9999" → "PL10000" (overflow past 4 digits)', () => {
    expect(generateNextCode(['PL9999'])).toBe('PL10000');
  });

  it('sequential codes → next in sequence', () => {
    expect(generateNextCode(['PL0001', 'PL0002', 'PL0003'])).toBe('PL0004');
  });

  it('non-zero-based single code → increments correctly', () => {
    expect(generateNextCode(['PL0002'])).toBe('PL0003');
  });

  it('numeric max beats lexicographic: ["PL0001", "PL2"] → "PL0003"', () => {
    // "PL2" parses as numeric 2; max is 2, next is 3 → "PL0003"
    expect(generateNextCode(['PL0001', 'PL2'])).toBe('PL0003');
  });

  it('["PL9998", "PL9999"] → "PL10000" (5-digit continuation)', () => {
    expect(generateNextCode(['PL9998', 'PL9999'])).toBe('PL10000');
  });

  it('invalid codes are ignored, valid code determines next', () => {
    expect(generateNextCode(['INVALID', 'PL0001', 'ABC'])).toBe('PL0002');
  });
});
