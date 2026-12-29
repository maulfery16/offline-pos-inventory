import { describe, expect, it } from 'vitest';
import { parseImportPrice } from '../importPrice';

describe('parseImportPrice', () => {
  it('accepts plain numbers and empty cells', () => {
    expect(parseImportPrice(2500)).toEqual({ ok: true, value: 2500 });
    expect(parseImportPrice('2500')).toEqual({ ok: true, value: 2500 });
    expect(parseImportPrice('')).toEqual({ ok: true, value: 0 });
    expect(parseImportPrice(null)).toEqual({ ok: true, value: 0 });
  });

  it('accepts Rupiah prefix, thousand dots, and decimal comma', () => {
    expect(parseImportPrice('Rp 2.500')).toEqual({ ok: true, value: 2500 });
    expect(parseImportPrice('Rp. 2.500,-')).toEqual({ ok: true, value: 2500 });
    expect(parseImportPrice('2.500,50')).toEqual({ ok: true, value: 2500.5 });
    expect(parseImportPrice('Rp 1.250.000')).toEqual({ ok: true, value: 1_250_000 });
    expect(parseImportPrice('2500.50')).toEqual({ ok: true, value: 2500.5 });
  });

  it('rejects malformed, negative, or out-of-range values', () => {
    expect(parseImportPrice('abc')).toEqual({ ok: false });
    expect(parseImportPrice('-100')).toEqual({ ok: false });
    expect(parseImportPrice('12.34.56')).toEqual({ ok: false });
    expect(parseImportPrice('1,250.00')).toEqual({ ok: false });
    expect(parseImportPrice(1_000_000_000)).toEqual({ ok: false });
  });
});
