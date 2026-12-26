import { beforeEach, describe, expect, it, vi } from 'vitest';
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

  it('menyimpan transaksi ditahan ke localStorage dan memulihkannya setelah reload', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => storage.set(k, v),
        removeItem: (k: string) => storage.delete(k),
      },
    });
    useCartStore.getState().addItem(item());
    useCartStore.getState().holdTransaction();
    expect(storage.get('pos.heldTransactions')).toContain('p1');

    // Simulate a page reload: memory state is empty, then hydrate from storage.
    useCartStore.setState({ heldTransactions: [] });
    useCartStore.getState().hydrateHeld();
    expect(useCartStore.getState().heldTransactions).toHaveLength(1);

    const heldId = useCartStore.getState().heldTransactions[0].id;
    useCartStore.getState().restoreTransaction(heldId);
    expect(items()).toHaveLength(1);
    expect(useCartStore.getState().heldTransactions).toHaveLength(0);
    vi.unstubAllGlobals();
  });

  it('memisahkan transaksi ditahan per tenant, cabang, dan perangkat', () => {
    const storage = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    };
    vi.stubGlobal('localStorage', mockStorage);
    vi.stubGlobal('window', { localStorage: mockStorage });
    const setBranch = (branchId: string) => {
      storage.set(
        'sessionInfo',
        JSON.stringify({
          tenantId: 'tenant-1',
          branchId,
          deviceId: 'device-1',
          expiresAt: Date.now() + 60_000,
        }),
      );
    };

    setBranch('branch-a');
    useCartStore.getState().addItem(item());
    useCartStore.getState().holdTransaction();
    expect(storage.has('pos.heldTransactions:tenant-1:branch-a:device-1')).toBe(true);

    setBranch('branch-b');
    useCartStore.setState({ heldTransactions: [] });
    useCartStore.getState().hydrateHeld();
    expect(useCartStore.getState().heldTransactions).toHaveLength(0);

    setBranch('branch-a');
    useCartStore.getState().hydrateHeld();
    expect(useCartStore.getState().heldTransactions).toHaveLength(1);

    useCartStore.setState({ heldTransactions: [], items: [] });
    vi.unstubAllGlobals();
  });
});
