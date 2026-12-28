/**
 * Resolves scanned barcode or SKU input to a POS product and selling unit.
 */

export interface BarcodeProduct {
  id: string;
  sku: string;
  baseBarcode?: string | null;
  barcode?: string | null;
}

export interface BarcodeConversion {
  productId: string;
  unitId: string;
  barcode: string | null;
}

export interface BarcodeMatch<T extends BarcodeProduct> {
  product: T;
  unitId: string | null;
  matchedBy: 'sku' | 'baseBarcode' | 'barcode' | 'conversionBarcode';
}

/** Resolves one scanned code with priority: SKU, base barcode, legacy barcode, conversion barcode. */
export function resolveBarcode<T extends BarcodeProduct>(
  rawCode: string,
  products: readonly T[],
  conversions: readonly BarcodeConversion[] = [],
): BarcodeMatch<T> | null {
  const code = rawCode.trim();
  if (!code) return null;
  const lower = code.toLowerCase();

  const bySku = products.find((product) => product.sku.trim().toLowerCase() === lower);
  if (bySku) return { product: bySku, unitId: null, matchedBy: 'sku' };

  const byBaseBarcode = products.find((product) => product.baseBarcode?.trim() === code);
  if (byBaseBarcode) {
    return { product: byBaseBarcode, unitId: null, matchedBy: 'baseBarcode' };
  }

  const byLegacyBarcode = products.find((product) => product.barcode?.trim() === code);
  if (byLegacyBarcode) {
    return { product: byLegacyBarcode, unitId: null, matchedBy: 'barcode' };
  }

  const conversion = conversions.find((item) => item.barcode?.trim() === code);
  if (!conversion) return null;
  const product = products.find((item) => item.id === conversion.productId);
  if (!product) return null;
  return { product, unitId: conversion.unitId, matchedBy: 'conversionBarcode' };
}
