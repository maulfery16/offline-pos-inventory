/** Feature: master-supplier — inbound receipt history types */

export interface InboundReceiptLine {
  id: string;
  productSku: string;
  productName: string;
  batchNumber: string | null;
  expiryDate: string | null;
  qty: number;
  unitCost: number;
  subtotal: number;
  bonusQty: number;
  discountAmount: number;
}

export interface InboundReceipt {
  id: string;
  invoiceNumber: string;
  receivedDate: string;
  createdAt: string;
  discountAmount: number;
  freightCost: number;
  supplier: { code: string; name: string };
  branch: { name: string };
  userName: string | null;
  lineCount: number;
  totalQty: number;
  totalCogs: number;
  lines: InboundReceiptLine[];
}

export interface InventoryProduct {
  id: string;
  sku: string;
  name: string;
  itemType: string;
  trackExpiry: boolean;
  categoryId: string | null;
  categoryName?: string | null;
  rack: string | null;
  reorderPoint: number;
  baseUnitId: string | null;
  baseUnitCode?: string | null;
  baseBarcode: string | null;
  barcode: string | null;
  priceScheme: string;
  basePrice: number;
  defaultPrice: number;
  baseCost: number;
}

export interface InventoryUnit {
  id: string;
  code: string;
  name: string | null;
}

export interface InventoryConversion {
  id: string;
  productId: string;
  unitId: string;
  conversionFactor: number;
  barcode: string | null;
}
