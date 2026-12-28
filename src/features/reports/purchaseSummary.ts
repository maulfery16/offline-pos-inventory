/**
 * Aggregates purchase receipts, supplier credits, and per-item purchase totals.
 */

import { roundMoney } from '@/shared/utils/currency';

export interface PurchaseBatchLike {
  productId: string;
  initialQty: number;
  unitCost: unknown;
  product: { sku: string; name: string };
}

export interface PurchaseReceiptLike {
  supplierId: string;
  supplier: { name: string };
  batches: PurchaseBatchLike[];
}

export interface PurchaseCreditLike {
  id: string;
  documentNumber: string;
  supplierName: string;
  creditDate: Date | string;
  totalCost: unknown;
}

export interface PurchaseSummaryResult {
  summary: {
    invoiceCount: number;
    totalQty: number;
    totalCogs: number;
    returnCount: number;
    totalReturns: number;
  };
  perSupplier: Array<{
    supplierId: string;
    supplierName: string;
    invoiceCount: number;
    totalQty: number;
    totalCogs: number;
  }>;
  perItem: Array<{
    productId: string;
    sku: string;
    productName: string;
    qty: number;
    totalCogs: number;
  }>;
  returns: Array<{
    id: string;
    documentNumber: string;
    supplierName: string;
    creditDate: string;
    totalCost: number;
  }>;
}

const num = (value: unknown): number => Number(value) || 0;

/** Purchase report aggregates: receipts (with batches) + posted supplier credits. */
export function summarizePurchases(
  receipts: PurchaseReceiptLike[],
  credits: PurchaseCreditLike[],
): PurchaseSummaryResult {
  let totalQty = 0;
  let totalCogs = 0;
  const supplierMap = new Map<string, PurchaseSummaryResult['perSupplier'][number]>();
  const itemMap = new Map<string, PurchaseSummaryResult['perItem'][number]>();

  for (const receipt of receipts) {
    const supplier = supplierMap.get(receipt.supplierId) ?? {
      supplierId: receipt.supplierId,
      supplierName: receipt.supplier?.name ?? receipt.supplierId,
      invoiceCount: 0,
      totalQty: 0,
      totalCogs: 0,
    };
    supplier.invoiceCount += 1;

    for (const batch of receipt.batches) {
      const qty = num(batch.initialQty);
      const value = roundMoney(qty * num(batch.unitCost));
      totalQty += qty;
      totalCogs = roundMoney(totalCogs + value);
      supplier.totalQty += qty;
      supplier.totalCogs = roundMoney(supplier.totalCogs + value);

      const item = itemMap.get(batch.productId) ?? {
        productId: batch.productId,
        sku: batch.product?.sku ?? batch.productId,
        productName: batch.product?.name ?? batch.productId,
        qty: 0,
        totalCogs: 0,
      };
      item.qty += qty;
      item.totalCogs = roundMoney(item.totalCogs + value);
      itemMap.set(batch.productId, item);
    }
    supplierMap.set(receipt.supplierId, supplier);
  }

  let totalReturns = 0;
  for (const credit of credits) totalReturns = roundMoney(totalReturns + num(credit.totalCost));

  return {
    summary: {
      invoiceCount: receipts.length,
      totalQty,
      totalCogs,
      returnCount: credits.length,
      totalReturns,
    },
    perSupplier: Array.from(supplierMap.values()).sort((a, b) => b.totalCogs - a.totalCogs),
    perItem: Array.from(itemMap.values()).sort((a, b) => b.totalCogs - a.totalCogs),
    returns: credits
      .map((credit) => ({
        id: credit.id,
        documentNumber: credit.documentNumber,
        supplierName: credit.supplierName,
        creditDate: new Date(credit.creditDate).toISOString(),
        totalCost: num(credit.totalCost),
      }))
      .sort((a, b) => b.creditDate.localeCompare(a.creditDate)),
  };
}
