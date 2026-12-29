export interface PosUnitConversion {
  unitId: string;
  conversionFactor: number;
  barcode: string | null;
  unitCost: number;
}

export interface PosPriceTier {
  unitId: string;
  priceScheme: string;
  qtyFrom: number | null;
  qtyTo: number | null;
  customerGroupId: string | null;
  price: number;
}

export interface PosProduct {
  id: string;
  sku: string;
  name: string;
  itemType: string;
  basePrice: number;
  defaultPrice: number;
  baseCost: number;
  priceScheme: string;
  baseUnitId: string | null;
  baseBarcode: string | null;
  barcode: string | null;
  reorderPoint: number;
  trackExpiry: boolean;
  quickOrder?: number | null;
  unitConversions: PosUnitConversion[];
  priceTiers: PosPriceTier[];
}

export interface PosBatch {
  id: string;
  productId: string;
  batchNumber: string | null;
  expiryDate: string | null;
  receivedDate: string;
  currentQty: number;
  unitCost: number;
  isBlocked: boolean;
}

export interface PosUnit {
  id: string;
  code: string;
  name: string | null;
}

export interface PosCustomer {
  id: string;
  name: string;
  customerGroupId: string;
  discountType: 'PER_ITEM' | 'PER_FAKTUR' | null;
}

export interface PosCustomerGroup {
  id: string;
  code: string;
  name: string;
  discount: number;
  priceLevel: number;
}

export interface PosCatalog {
  products: PosProduct[];
  batches: PosBatch[];
  units: PosUnit[];
  customerGroups: PosCustomerGroup[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface RecentSaleItem {
  name: string;
  quantity: number;
  sellingPrice: number;
}

export interface RecentSale {
  id: string;
  receiptNumber: string;
  transactionDate: string;
  totalAmount: number;
  discountAmount: number;
  roundingAmount: number;
  paymentMethod: string;
  paymentReference: string | null;
  cashReceived: number;
  status: string;
  items: RecentSaleItem[];
}

export interface RecentSalesResponse {
  data: RecentSale[];
  todayCount: number;
}
