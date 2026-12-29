/**
 * Parses price cells from imported Excel files, accepting plain numbers and
 * common Indonesian Rupiah formatting while rejecting ambiguous values.
 */

export type ParsedImportPrice = { ok: true; value: number } | { ok: false };

const MAX_PRICE = 999_999_999.99;

/**
 * Parses a numeric/string price cell.
 *
 * Empty cells become 0; formatted values like `Rp 2.500` and `2.500,50`
 * become 2500 and 2500.5. Ambiguous or malformed input returns `{ ok: false }`.
 */
export function parseImportPrice(raw: unknown): ParsedImportPrice {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0 || raw > MAX_PRICE) return { ok: false };
    return { ok: true, value: Math.round(raw * 100) / 100 };
  }

  let text = String(raw ?? '').trim();
  if (!text) return { ok: true, value: 0 };
  text = text.replace(/^(rp\.?|idr)\s*/i, '').replace(/\s+/g, '').replace(/[,.]-$/, '');
  if (!/^\d[\d.,]*$/.test(text)) return { ok: false };

  let normalized: string;
  if (text.includes(',')) {
    if (!/^\d{1,3}(\.\d{3})*(,\d+)?$/.test(text) && !/^\d+(,\d+)?$/.test(text)) {
      return { ok: false };
    }
    normalized = text.replace(/\./g, '').replace(',', '.');
  } else if (text.includes('.')) {
    if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
      normalized = text.replace(/\./g, '');
    } else if (/^\d+\.\d{1,2}$/.test(text)) {
      normalized = text;
    } else {
      return { ok: false };
    }
  } else {
    if (!/^\d+$/.test(text)) return { ok: false };
    normalized = text;
  }

  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0 || value > MAX_PRICE) return { ok: false };
  return { ok: true, value: Math.round(value * 100) / 100 };
}
