import { describe, expect, it } from 'vitest';
import { persistSale } from './checkout';

describe('persistSale', () => {
  it('throws when the local write fails so the caller can keep the cart', async () => {
    const db = {
      write: async () => {
        throw new Error('disk full');
      },
      collections: { get: () => ({ create: async () => undefined }) },
    };
    await expect(
      persistSale(db as any, {
        txRef: 'tx-1',
        cashierId: 'u-1',
        paymentMethod: 'tunai',
        totalAmount: 1000,
        cashReceived: 1000,
        items: [],
      }),
    ).rejects.toThrow('disk full');
  });

  it('writes the transaction header and each item', async () => {
    const created: string[] = [];
    const db = {
      write: async (fn: () => Promise<void>) => fn(),
      collections: {
        get: (name: string) => ({
          create: async (fn: (_record: any) => void) => {
            const record: any = { _raw: {} };
            fn(record);
            created.push(name);
            if (name === 'transactions') {
              expect(record._raw.id).toBe('tx-1');
              expect(record.totalAmount).toBe(900);
              expect(record.discountAmount).toBe(100);
              expect(record.customerId).toBe('cust-1');
              expect(record.status).toBe('pending_sync');
            } else {
              expect(record.transactionId).toBe('tx-1');
              expect(record.productName).toBe('Kopi');
            }
          },
        }),
      },
    };
    await persistSale(db as any, {
      txRef: 'tx-1',
      cashierId: 'u-1',
      customerId: 'cust-1',
      paymentMethod: 'tunai',
      totalAmount: 900,
      discountAmount: 100,
      cashReceived: 2000,
      items: [
        {
          productId: 'p-1',
          name: 'Kopi',
          quantity: 1,
          sellingPrice: 1000,
          unitId: '',
          unitFactor: 1,
        },
      ],
    });
    expect(created).toEqual(['transactions', 'transaction_items']);
  });
});
