import { describe, it, expect } from 'vitest';
import { filterSelectOptions } from '.././select';

const options = [
  { value: '1', label: 'Budi Santoso' },
  { value: '2', label: 'Siti Aminah' },
  { value: '3', label: 'UMUM (tanpa pelanggan)' },
];

describe('filterSelectOptions', () => {
  it('returns all options when the query is blank', () => {
    expect(filterSelectOptions(options, '')).toHaveLength(3);
    expect(filterSelectOptions(options, '   ')).toHaveLength(3);
  });

  it('matches case-insensitively and ignores surrounding spaces', () => {
    expect(filterSelectOptions(options, '  budi ').map((o) => o.value)).toEqual(['1']);
    expect(filterSelectOptions(options, 'UMUM').map((o) => o.value)).toEqual(['3']);
  });

  it('returns an empty list when nothing matches', () => {
    expect(filterSelectOptions(options, 'zzz')).toEqual([]);
  });

  it('matches optional barcode keywords without showing them in the label', () => {
    const withBarcode = [
      { value: '1', label: 'Indomie Goreng · SKU-001', keywords: '8992388011565' },
    ];
    expect(filterSelectOptions(withBarcode, '8992388011565').map((o) => o.value)).toEqual(['1']);
  });
});
