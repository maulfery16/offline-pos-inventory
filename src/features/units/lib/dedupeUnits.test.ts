import { describe, expect, it } from 'vitest';
import { dedupeUnitsByCode } from './dedupeUnits';

describe('dedupeUnitsByCode', () => {
  it('collapses case variants, keeping the first row', () => {
    const units = [
      { id: 'a', code: 'PCS' },
      { id: 'b', code: 'pcs' },
      { id: 'c', code: 'pcs ' },
      { id: 'd', code: 'LUSIN' },
    ];
    expect(dedupeUnitsByCode(units).map((u) => u.id)).toEqual(['a', 'd']);
  });

  it('keeps distinct codes in order', () => {
    const units = [
      { id: 'a', code: 'BOTOL' },
      { id: 'b', code: 'KG' },
    ];
    expect(dedupeUnitsByCode(units)).toEqual(units);
  });
});
