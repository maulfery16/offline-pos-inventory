import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cartKey, useCartStore, type CartItem } from '.././store';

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

describe('cart store — multi-unit', () => {
  it('merges lines with the same product+unit and uses the latest price', () => {
    useCartStore.getState().addItem(item());
    useCartStore.getState().addItem(item({ sellingPrice: 900 }));
    expect(items()).toHaveLength(1);
    expect(items()[0]).toMatchObject({ quantity: 2, sellingPrice: 900 });
  });

  it('keeps lines separate for different units', () => {
    useCartStore.getState().addItem(item());
    useCartStore.getState().addItem(item({ unitId: 'dus', unitCode: 'DUS', unitFactor: 40 }));
    expect(items()).toHaveLength(2);
    expect(items().map((i) => i.unitId)).toEqual(['pcs', 'dus']);
  });

  it('changing units merges quantity into the target unit line', () => {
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

  it('subtotal uses qty × price per selling unit', () => {
    useCartStore.getState().addItem(item({ unitId: 'dus', unitCode: 'DUS', unitFactor: 40, sellingPrice: 40000 }));
    useCartStore.getState().updateQty(cartKey('p1', 'dus'), 2);
    expect(useCartStore.getState().subtotal()).toBe(80000);
  });

  it('persists held transactions to localStorage and restores them after reload', () => {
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

  it('keeps held transactions separate per tenant, branch, and device', () => {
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
