export interface CheckoutItem {
  productId: string;
  name: string;
  quantity: number;
  sellingPrice: number;
  unitId: string;
  unitFactor: number;
}

export interface CheckoutInput {
  txRef: string;
  cashierId: string;
  customerId?: string | null;
  paymentMethod: string;
  totalAmount: number;
  discountAmount?: number;
  manualDiscountAmount?: number;
  roundingAmount?: number;
  paymentReference?: string | null;
  discountApproval?: string | null;
  cashReceived: number;
  items: CheckoutItem[];
}

interface LocalCollection {
  create: (_fn: (_record: any) => void) => Promise<unknown>;
}

interface LocalDatabase {
  write: (_fn: () => Promise<void>) => Promise<void>;
  collections: { get: (_name: string) => LocalCollection };
}

/**
 * Writes the sale to WatermelonDB. Throws when the local write fails so the
 * caller can keep the cart and avoid printing a receipt for an unrecorded sale.
 */
export async function persistSale(db: LocalDatabase, input: CheckoutInput): Promise<void> {
  if (!db) throw new Error('Database lokal belum siap');
  await db.write(async () => {
    const txCollection = db.collections.get('transactions');
    await txCollection.create((tx: any) => {
      tx._raw.id = input.txRef;
      tx.branchId = 'local';
      tx.cashierId = input.cashierId;
      tx.paymentMethod = input.paymentMethod;
      tx.totalAmount = input.totalAmount;
      tx.discountAmount = input.discountAmount ?? 0;
      tx.manualDiscountAmount = input.manualDiscountAmount ?? 0;
      tx.roundingAmount = input.roundingAmount ?? 0;
      tx.paymentReference = input.paymentReference ?? null;
      tx.discountApproval = input.discountApproval ?? null;
      tx.customerId = input.customerId ?? null;
      tx.cashReceived = input.cashReceived;
      tx.status = 'pending_sync';
    });
    const itemCollection = db.collections.get('transaction_items');
    for (const item of input.items) {
      await itemCollection.create((ti: any) => {
        ti.transactionId = input.txRef;
        ti.productId = item.productId;
        ti.productName = item.name;
        ti.quantity = item.quantity;
        ti.sellingPrice = item.sellingPrice;
        ti.unitId = item.unitId || null;
        ti.unitFactor = item.unitFactor;
      });
    }
  });
}
