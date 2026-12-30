import { describe, expect, it } from 'vitest';
import { escapeCsvCell } from '../csv';

describe('escapeCsvCell', () => {
  it('neutralizes formula-looking text', () => {
    expect(escapeCsvCell('=HYPERLINK("x")')).toMatch(/^"'=/);
    expect(escapeCsvCell('+cmd')).toBe("'+cmd");
    expect(escapeCsvCell('-2')).toBe("'-2");
    expect(escapeCsvCell('@x')).toBe("'@x");
    expect(escapeCsvCell('\tx')).toBe("'\tx");
  });

  it('keeps numeric values numeric', () => {
    expect(escapeCsvCell(-2)).toBe('-2');
    expect(escapeCsvCell(10)).toBe('10');
  });

  it('quotes delimiters, quotes, and newlines', () => {
    expect(escapeCsvCell('Gula, "Premium"')).toBe('"Gula, ""Premium"""');
    expect(escapeCsvCell('Gula; Premium')).toBe('"Gula; Premium"');
    expect(escapeCsvCell('a\nb')).toBe('"a\nb"');
  });

  it('keeps plain text and empty values unquoted', () => {
    expect(escapeCsvCell('Gula Pasir')).toBe('Gula Pasir');
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
  });
});
