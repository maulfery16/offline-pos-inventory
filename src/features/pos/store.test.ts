import { beforeEach, describe, expect, it } from 'vitest';
import { cartKey, useCartStore, type CartItem } from './store';

const item = (overrides: Partial<Omit<CartItem, 'quantity'>> = {}): Omit<CartItem, 'quantity'> => ({
  productId: 'p1',
  name: 'Produk',
  sku: 'SKU-1',
  unitId: 'pcs',
  unitCode: 'PCS',
  unitFactor: 1,
  sellingPrice: 1000,
  expiryStatus: 'ok',
  ...overrides,
});

const items = () => useCartStore.getState().items;

beforeEach(() => useCartStore.getState().clearCart());

describe('cart store — multi satuan', () => {
  it('menggabung baris dengan produk+satuan sama dan memakai harga terbaru', () => {
    useCartStore.getState().addItem(item());
    useCartStore.getState().addItem(item({ sellingPrice: 900 }));
    expect(items()).toHaveLength(1);
    expect(items()[0]).toMatchObject({ quantity: 2, sellingPrice: 900 });
  });

  it('memisahkan baris untuk satuan berbeda', () => {
    useCartStore.getState().addItem(item());
    useCartStore.getState().addItem(item({ unitId: 'dus', unitCode: 'DUS', unitFactor: 40 }));
    expect(items()).toHaveLength(2);
    expect(items().map((i) => i.unitId)).toEqual(['pcs', 'dus']);
  });

  it('ganti satuan menggabung kuantitas ke baris satuan tujuan', () => {
    useCartStore.getState().addItem(item());
    useCartStore.getState().updateQty(cartKey('p1', 'pcs'), 2);
    useCartStore.getState().addItem(item({ unitId: 'dus', unitCode: 'DUS', unitFactor: 40 }));

    useCartStore.getState().setUnit(cartKey('p1', 'pcs'), {
      unitId: 'dus',
      unitCode: 'DUS',
      unitFactor: 40,
    });

    expect(items()).toHaveLength(1);
    expect(items()[0]).toMatchObject({ unitId: 'dus', quantity: 3 });
  });

  it('subtotal memakai qty × harga per satuan jual', () => {
    useCartStore.getState().addItem(item({ unitId: 'dus', unitCode: 'DUS', unitFactor: 40, sellingPrice: 40000 }));
    useCartStore.getState().updateQty(cartKey('p1', 'dus'), 2);
    expect(useCartStore.getState().subtotal()).toBe(80000);
  });
});
