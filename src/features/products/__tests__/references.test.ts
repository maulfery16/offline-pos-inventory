import { describe, expect, it } from 'vitest';
import { validateProductReferences } from '.././references';

function client(counts: { category?: number; brand?: number; unit?: number; customerGroup?: number }) {
  const make = (n?: number) => ({ count: async () => n ?? 0 });
  return {
    category: make(counts.category),
    brand: make(counts.brand),
    unit: make(counts.unit),
    customerGroup: make(counts.customerGroup),
  };
}

const base = {
  categoryId: null,
  brandId: null,
  baseUnitId: 'u1',
  conversions: [{ unitId: 'u2' }],
  priceTiers: [
    { unitId: 'u1', customerGroupId: 'g1' },
    { unitId: 'u2', customerGroupId: null },
  ],
};

describe('validateProductReferences', () => {
  it('accepts references that all belong to the tenant', async () => {
    expect(await validateProductReferences(client({ unit: 2, customerGroup: 1 }), 't1', base)).toBeNull();
  });

  it('rejects a unit or customer group missing from the tenant', async () => {
    expect(await validateProductReferences(client({ unit: 1, customerGroup: 1 }), 't1', base)).toContain(
      'Satuan',
    );
    expect(await validateProductReferences(client({ unit: 2, customerGroup: 0 }), 't1', base)).toContain(
      'Grup pelanggan',
    );
  });
});
