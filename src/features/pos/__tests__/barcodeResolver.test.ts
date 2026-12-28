import { describe, expect, it } from 'vitest';
import { resolveBarcode } from '.././barcodeResolver';

const products = [
  { id: 'p1', sku: 'SKU-001', baseBarcode: '8990001', barcode: 'LEGACY-1' },
  { id: 'p2', sku: 'SKU-002', baseBarcode: '8990002', barcode: null },
];
const conversions = [{ productId: 'p2', unitId: 'unit-box', barcode: '8999002' }];

describe('resolveBarcode', () => {
  it('resolves SKU case-insensitively and trims input', () => {
    expect(resolveBarcode('  sku-001 ', products, conversions)).toMatchObject({
      product: { id: 'p1' },
      unitId: null,
      matchedBy: 'sku',
    });
  });

  it('resolves base barcode, legacy barcode, and conversion barcode with its unit', () => {
    expect(resolveBarcode('8990001', products, conversions)?.matchedBy).toBe('baseBarcode');
    expect(resolveBarcode('LEGACY-1', products, conversions)?.matchedBy).toBe('barcode');
    expect(resolveBarcode('8999002', products, conversions)).toMatchObject({
      product: { id: 'p2' },
      unitId: 'unit-box',
      matchedBy: 'conversionBarcode',
    });
  });

  it('prefers SKU over barcode and returns null for unknown or empty codes', () => {
    const conflict = [{ id: 'p1', sku: '123', baseBarcode: null, barcode: null }, ...products];
    expect(resolveBarcode('123', conflict, conversions)?.matchedBy).toBe('sku');
    expect(resolveBarcode('UNKNOWN', products, conversions)).toBeNull();
    expect(resolveBarcode('   ', products, conversions)).toBeNull();
  });
});
