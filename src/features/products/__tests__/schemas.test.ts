/**
 * Feature: master-data-product-revamp, Tasks 7.1–7.3
 * Unit + property tests for the ProductForm Zod schemas.
 */
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { productGeneralSchema, unitConversionRowSchema, productFormSchema } from '../schemas';

const UNIT_A = '11111111-1111-4111-8111-111111111111';
const UNIT_B = '22222222-2222-4222-8222-222222222222';
const UNIT_C = '44444444-4444-4444-8444-444444444444';

const validForm = {
  itemType: 'INV' as const,
  sku: 'SKU-001',
  name: 'Produk Contoh',
  categoryId: null,
  brandId: null,
  rack: null,
  note: null,
  baseUnitId: UNIT_A,
  baseCost: 5000,
  baseBarcode: null,
  conversions: [],
  priceScheme: 'SINGLE' as const,
  basePrice: 7500,
  priceTiers: [],
};

describe('productGeneralSchema', () => {
  it('accepts a valid general payload', () => {
    const { itemType, sku, name } = validForm;
    expect(productGeneralSchema.safeParse({ itemType, sku, name }).success).toBe(true);
  });

  it('defaults batch/expiry tracking off and accepts an explicit opt-in', () => {
    const base = { itemType: 'INV' as const, sku: 'X', name: 'Y' };
    const off = productGeneralSchema.safeParse(base);
    expect(off.success && off.data.trackExpiry).toBe(false);
    const on = productGeneralSchema.safeParse({ ...base, trackExpiry: true });
    expect(on.success && on.data.trackExpiry).toBe(true);
  });

  it('rejects a missing itemType', () => {
    expect(productGeneralSchema.safeParse({ sku: 'X', name: 'Y' }).success).toBe(false);
  });

  it('rejects an unknown itemType', () => {
    expect(productGeneralSchema.safeParse({ itemType: 'XYZ', sku: 'X', name: 'Y' }).success).toBe(
      false,
    );
  });

  it('rejects note longer than 1000 characters', () => {
    const parsed = productGeneralSchema.safeParse({
      itemType: 'INV',
      sku: 'X',
      name: 'Y',
      note: 'a'.repeat(1001),
    });
    expect(parsed.success).toBe(false);
  });

  it('accepts note of exactly 1000 characters', () => {
    const parsed = productGeneralSchema.safeParse({
      itemType: 'INV',
      sku: 'X',
      name: 'Y',
      note: 'a'.repeat(1000),
    });
    expect(parsed.success).toBe(true);
  });
});

describe('unitConversionRowSchema — conversionFactor boundaries', () => {
  const parse = (conversionFactor: number) =>
    unitConversionRowSchema.safeParse({
      unitId: UNIT_B,
      conversionFactor,
      unitCost: 1000,
    }).success;

  it('rejects 1', () => expect(parse(1)).toBe(false));
  it('accepts 2', () => expect(parse(2)).toBe(true));
  it('accepts 10000', () => expect(parse(10000)).toBe(true));
  it('rejects 10001', () => expect(parse(10001)).toBe(false));
  it('rejects non-integer 2.5', () => expect(parse(2.5)).toBe(false));
});

describe('productFormSchema', () => {
  it('accepts the full form', () => {
    expect(productFormSchema.safeParse(validForm).success).toBe(true);
  });

  it('rejects duplicate barcodes inside one product', () => {
    const baseVsConversion = productFormSchema.safeParse({
      ...validForm,
      baseBarcode: '8991234567890',
      conversions: [
        { unitId: UNIT_B, conversionFactor: 12, barcode: '8991234567890', unitCost: 60000 },
      ],
    });
    expect(baseVsConversion.success).toBe(false);

    const twoConversions = productFormSchema.safeParse({
      ...validForm,
      conversions: [
        { unitId: UNIT_B, conversionFactor: 12, barcode: '8991234567890', unitCost: 60000 },
        { unitId: UNIT_C, conversionFactor: 24, barcode: ' 8991234567890 ', unitCost: 120000 },
      ],
    });
    expect(twoConversions.success).toBe(false);
  });

  it('blocks submit when a conversion reuses the base unit', () => {
    const parsed = productFormSchema.safeParse({
      ...validForm,
      conversions: [{ unitId: UNIT_A, conversionFactor: 12, unitCost: 1000 }],
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0].path).toEqual(['conversions', 0, 'unitId']);
    }
  });

  it('rejects a base price of 0', () => {
    expect(productFormSchema.safeParse({ ...validForm, basePrice: 0 }).success).toBe(false);
  });

  it('accepts omitted, null, and integer quickOrder 1..9999 only', () => {
    expect(productFormSchema.safeParse(validForm).success).toBe(true);
    expect(productFormSchema.safeParse({ ...validForm, quickOrder: null }).success).toBe(true);
    expect(productFormSchema.safeParse({ ...validForm, quickOrder: 1 }).success).toBe(true);
    expect(productFormSchema.safeParse({ ...validForm, quickOrder: 9999 }).success).toBe(true);
    expect(productFormSchema.safeParse({ ...validForm, quickOrder: 0 }).success).toBe(false);
    expect(productFormSchema.safeParse({ ...validForm, quickOrder: 10000 }).success).toBe(false);
    expect(productFormSchema.safeParse({ ...validForm, quickOrder: 1.5 }).success).toBe(false);
  });

  const conv = { unitId: UNIT_B, conversionFactor: 12, barcode: null, unitCost: 60000 };
  const withConversion = { ...validForm, conversions: [conv] };

  const schemeForm = (
    priceScheme: 'BY_QTY' | 'BY_LEVEL' | 'BY_UNIT',
    priceTiers: unknown[],
    extra: Record<string, unknown> = {},
  ) => ({ ...withConversion, priceScheme, priceTiers, ...extra });

  it('rejects a price tier for a unit outside the product units', () => {
    const parsed = productFormSchema.safeParse(
      schemeForm('BY_UNIT', [{ unitId: '99999999-9999-4999-8999-999999999999', price: 1000 }]),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0].path).toEqual(['priceTiers', 0, 'unitId']);
    }
  });

  it('BY_UNIT: rejects duplicate units but accepts base + conversion', () => {
    expect(
      productFormSchema.safeParse(
        schemeForm('BY_UNIT', [
          { unitId: UNIT_A, price: 1000 },
          { unitId: UNIT_B, price: 10000 },
        ]),
      ).success,
    ).toBe(true);
    expect(
      productFormSchema.safeParse(
        schemeForm('BY_UNIT', [
          { unitId: UNIT_A, price: 1000 },
          { unitId: UNIT_A, price: 2000 },
        ]),
      ).success,
    ).toBe(false);
  });

  it('BY_QTY: requires qtyFrom and qtyTo greater than qtyFrom', () => {
    expect(
      productFormSchema.safeParse(
        schemeForm('BY_QTY', [{ unitId: UNIT_A, qtyFrom: 1, qtyTo: 10, price: 1000 }]),
      ).success,
    ).toBe(true);
    expect(
      productFormSchema.safeParse(
        schemeForm('BY_QTY', [{ unitId: UNIT_A, qtyFrom: null, qtyTo: 10, price: 1000 }]),
      ).success,
    ).toBe(false);
    expect(
      productFormSchema.safeParse(
        schemeForm('BY_QTY', [{ unitId: UNIT_A, qtyFrom: 10, qtyTo: 10, price: 1000 }]),
      ).success,
    ).toBe(false);
  });

  it('BY_QTY: rejects overlapping ranges within the same unit', () => {
    const parsed = productFormSchema.safeParse(
      schemeForm('BY_QTY', [
        { unitId: UNIT_A, qtyFrom: 1, qtyTo: 10, price: 1000 },
        { unitId: UNIT_A, qtyFrom: 5, qtyTo: null, price: 900 },
      ]),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0].path).toEqual(['priceTiers', 1, 'qtyFrom']);
    }
    // Separate ranges remain valid
    expect(
      productFormSchema.safeParse(
        schemeForm('BY_QTY', [
          { unitId: UNIT_A, qtyFrom: 1, qtyTo: 10, price: 1000 },
          { unitId: UNIT_A, qtyFrom: 11, qtyTo: null, price: 900 },
        ]),
      ).success,
    ).toBe(true);
  });

  it('BY_LEVEL: requires a level and blocks duplicate unit+level', () => {
    const GROUP_A = '44444444-4444-4444-8444-444444444444';
    const GROUP_B = '55555555-5555-4555-8555-555555555555';
    expect(
      productFormSchema.safeParse(
        schemeForm('BY_LEVEL', [{ unitId: UNIT_A, customerGroupId: null, price: 1000 }]),
      ).success,
    ).toBe(false);
    expect(
      productFormSchema.safeParse(
        schemeForm('BY_LEVEL', [
          { unitId: UNIT_A, customerGroupId: GROUP_A, price: 1000 },
          { unitId: UNIT_A, customerGroupId: GROUP_B, price: 900 },
        ]),
      ).success,
    ).toBe(true);
    expect(
      productFormSchema.safeParse(
        schemeForm('BY_LEVEL', [
          { unitId: UNIT_A, customerGroupId: GROUP_A, price: 1000 },
          { unitId: UNIT_A, customerGroupId: GROUP_A, price: 900 },
        ]),
      ).success,
    ).toBe(false);
  });
});

// Feature: master-data-product-revamp, Property 4: conversionFactor valid range
describe('Property 4 — conversionFactor valid range', () => {
  it('accepts exactly the integers in [2, 10000]', () => {
    fc.assert(
      fc.property(fc.integer(), (n) => {
        const accepted = unitConversionRowSchema.safeParse({
          unitId: UNIT_B,
          conversionFactor: n,
          unitCost: 1000,
        }).success;
        expect(accepted).toBe(n >= 2 && n <= 10000);
      }),
      { numRuns: 200 },
    );
  });
});

// Feature: master-data-product-revamp, Property 3: Note round-trip preservation
describe('Property 3 — note round-trip preservation', () => {
  it('keeps any 1–1000 character string unchanged', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', minLength: 1, maxLength: 1000 }), (note) => {
        const parsed = productGeneralSchema.safeParse({
          itemType: 'INV',
          sku: 'SKU-1',
          name: 'Nama',
          note,
        });
        expect(parsed.success).toBe(true);
        if (parsed.success) expect(parsed.data.note).toBe(note);
      }),
      { numRuns: 200 },
    );
  });
});
