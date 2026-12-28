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
