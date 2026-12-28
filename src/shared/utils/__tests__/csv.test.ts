import { describe, expect, it } from 'vitest';
import { escapeCsvCell } from '.././csv';

describe('escapeCsvCell', () => {
  it('guards spreadsheet formulas in strings', () => {
    expect(escapeCsvCell('=HYPERLINK("x")')).toMatch(/^"'=/);
    expect(escapeCsvCell('+cmd')).toBe("'+cmd");
    expect(escapeCsvCell('-2')).toBe("'-2");
    expect(escapeCsvCell('@x')).toBe("'@x");
    expect(escapeCsvCell('\tx')).toBe("'\tx");
  });

  it('keeps numbers numeric', () => {
    expect(escapeCsvCell(-2)).toBe('-2');
    expect(escapeCsvCell(10)).toBe('10');
  });

  it('quotes commas, quotes and newlines', () => {
    expect(escapeCsvCell('Gula, "Premium"')).toBe('"Gula, ""Premium"""');
    expect(escapeCsvCell('a\nb')).toBe('"a\nb"');
  });

  it('leaves plain text untouched', () => {
    expect(escapeCsvCell('Gula Pasir')).toBe('Gula Pasir');
    expect(escapeCsvCell(null)).toBe('');
  });
});
