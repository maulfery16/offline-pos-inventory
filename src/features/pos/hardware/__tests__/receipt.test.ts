/**
 * Property-based tests for receipt.ts
 *
 * Property 4: Receipt builder includes all required fields
 * Validates: Requirements 2.2, 2.6
 *
 * Property 5: Receipt currency format is Indonesian Rupiah
 * Validates: Requirements 2.6
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { buildReceipt, buildReceiptHtml, escapeHtml, formatRupiah, sanitizeReceiptText, wrapReceiptText, type ReceiptData } from '../receipt'

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Non-empty printable ASCII string (avoids control chars that mess up decoding) */
const printableString = fc.string({ minLength: 1, maxLength: 40 }).filter(
  (s) => s.trim().length > 0 && !/[\x00-\x1f\x7f]/.test(s),
)

const receiptItemArb = fc.record({
  name: printableString,
  quantity: fc.integer({ min: 1, max: 99 }),
  sellingPrice: fc.integer({ min: 0, max: 10_000_000 }),
})

const receiptDataArb: fc.Arbitrary<ReceiptData> = fc.record({
  storeName: printableString,
  branchName: printableString,
  receiptRef: printableString,
  transactionDate: fc.date({ min: new Date('2020-01-01'), max: new Date('2030-12-31') }),
  items: fc.array(receiptItemArb, { minLength: 1, maxLength: 10 }),
  subtotal: fc.integer({ min: 0, max: 100_000_000 }),
  paymentMethod: fc.constantFrom('Tunai', 'QRIS', 'Kartu'),
  cashReceived: fc.integer({ min: 0, max: 200_000_000 }),
  change: fc.integer({ min: 0, max: 100_000_000 }),
})

// ---------------------------------------------------------------------------
// Property 4: Receipt builder includes all required fields
// Validates: Requirements 2.2, 2.6
// ---------------------------------------------------------------------------

describe('Property 4: buildReceipt includes all required fields', () => {
  it('decoded output contains storeName, each item name, subtotal value, paymentMethod, and change', () => {
    fc.assert(
      fc.property(receiptDataArb, (data) => {
        const buffer = buildReceipt(data)
        const decoded = new TextDecoder('utf-8').decode(buffer)

        // storeName present
        expect(decoded).toContain(data.storeName)

        // each item name present
        for (const item of data.items) {
          expect(decoded).toContain(item.name)
          expect(decoded).toContain(String(item.quantity))
        }

        // subtotal amount present (formatted)
        expect(decoded).toContain(formatRupiah(data.subtotal))

        // paymentMethod present
        expect(decoded).toContain(data.paymentMethod)

        if (data.paymentMethod.trim().toLowerCase() === 'tunai') {
          if (data.cashReceived > 0) expect(decoded).toContain('Diterima')
          expect(decoded).toContain('Kembalian')
          expect(decoded).toContain(formatRupiah(data.change))
        } else {
          expect(decoded).not.toContain('Diterima')
          expect(decoded).not.toContain('Kembalian')
        }
      }),
      { numRuns: 100 },
    )
  })
})

// ---------------------------------------------------------------------------
// Property 5: formatRupiah returns valid Indonesian Rupiah format
// Validates: Requirements 2.6
// ---------------------------------------------------------------------------

describe('Property 5: formatRupiah produces Indonesian Rupiah format', () => {
  it('starts with "Rp" and uses period as thousands separator for whole numbers', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000_000 }), (amount) => {
        const result = formatRupiah(amount)

        // Must start with "Rp "
        expect(result).toMatch(/^Rp /)

        // Indonesian locale: NO comma in the output (no decimal portion for whole numbers)
        expect(result).not.toContain(',')

        // Numeric portion: only digits and periods (period = thousands separator in id-ID)
        const numericPart = result.replace('Rp ', '')
        expect(numericPart).toMatch(/^[\d.]+$/)

        // Value round-trips: remove period separators, parse, should equal original
        const reconstructed = parseInt(numericPart.replace(/\./g, ''), 10)
        expect(reconstructed).toBe(Math.round(amount))
      }),
      { numRuns: 100 },
    )
  })

  it('handles zero correctly', () => {
    expect(formatRupiah(0)).toBe('Rp 0')
  })

  it('formats 15000 as "Rp 15.000"', () => {
    expect(formatRupiah(15000)).toBe('Rp 15.000')
  })

  it('formats 1500000 as "Rp 1.500.000"', () => {
    expect(formatRupiah(1500000)).toBe('Rp 1.500.000')
  })
})


describe('receipt profiles and HTML fallback', () => {
  const sample: ReceiptData = {
    storeName: 'Toko <b>Aman</b> & Co',
    branchName: 'Cabang "Utama"',
    receiptRef: 'RCP-1',
    transactionDate: new Date('2026-12-16T03:00:00Z'),
    items: [{ name: 'Produk <script>alert(1)</script>', quantity: 2, unitCode: 'PCS', sellingPrice: 10000 }],
    subtotal: 20000,
    discount: 2000,
    rounding: 500,
    total: 18500,
    paymentMethod: 'QRIS',
    paymentReference: 'QRIS-<123>',
    cashReceived: 20000,
    change: 1500,
  };

  it('HTML fallback escapes values and includes discount, rounding, total and reference', () => {
    const html = buildReceiptHtml(sample, { paperWidth: 80, codepage: 'CP1252' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Toko &lt;b&gt;Aman&lt;/b&gt; &amp; Co');
    expect(html).toContain('Diskon');
    expect(html).toContain('Rp 2.000');
    expect(html).toContain('Pembulatan');
    expect(html).toContain('Rp 18.500');
    expect(html).toContain('QRIS-&lt;123&gt;');
    expect(html).toContain('width: 300px');
  });

  it('hides cash received and change rows for non-cash payments', () => {
    const text = new TextDecoder('latin1').decode(buildReceipt(sample));
    expect(text).not.toContain('Diterima');
    expect(text).not.toContain('Kembalian');
    const html = buildReceiptHtml(sample);
    expect(html).not.toContain('Diterima');
    expect(html).not.toContain('Kembalian');

    const cash = { ...sample, paymentMethod: 'Tunai' };
    const cashText = new TextDecoder('latin1').decode(buildReceipt(cash));
    expect(cashText).toContain('Diterima');
    expect(cashText).toContain('Kembalian');
    expect(cashText).toContain(formatRupiah(sample.change));
  });

  it('uses paper-width separators and transliterates unsupported Unicode', () => {
    const narrow = new TextDecoder('latin1').decode(buildReceipt(sample, { paperWidth: 58, codepage: 'CP437' }));
    const wide = new TextDecoder('latin1').decode(buildReceipt(sample, { paperWidth: 80, codepage: 'CP437' }));
    expect(narrow).toContain('-'.repeat(32));
    expect(narrow).not.toContain('-'.repeat(48));
    expect(wide).toContain('-'.repeat(48));
    expect(sanitizeReceiptText('Harga − Rp 5.000 ✓')).toBe('Harga - Rp 5.000 ');
    expect(escapeHtml('<&>')).toBe('&lt;&amp;&gt;');
    expect(wrapReceiptText('abcdefghij klm', 4)).toEqual(['abcd', 'efgh', 'ij', 'klm']);
  });
});
