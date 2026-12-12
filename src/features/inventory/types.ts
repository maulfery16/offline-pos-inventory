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
}

export interface InboundReceipt {
  id: string;
  invoiceNumber: string;
  receivedDate: string;
  createdAt: string;
  supplier: { code: string; name: string };
  branch: { name: string };
  lineCount: number;
  totalQty: number;
  totalHpp: number;
  lines: InboundReceiptLine[];
}
