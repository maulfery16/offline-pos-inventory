import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearLegacyOfflineState } from '.././legacyCleanup';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('clearLegacyOfflineState', () => {
  it('clears all held-cart keys when requested and preserves other local data', async () => {
    const data = new Map<string, string>([
      ['pos.heldTransactions', 'old'],
      ['pos.heldTransactions:tenant-1:branch-a:device-1', 'a'],
      ['pos.heldTransactions:tenant-1:branch-b:device-1', 'b'],
      ['sessionToken', 'keep-me'],
      ['offlineCredentials', 'legacy'],
    ]);
    const storage = {
      get length() {
        return data.size;
      },
      key: (index: number) => Array.from(data.keys())[index] ?? null,
      removeItem: (key: string) => {
        data.delete(key);
      },
    };
    vi.stubGlobal('window', { localStorage: storage });

    await clearLegacyOfflineState({ clearHeldCart: true });

    expect(data.has('pos.heldTransactions')).toBe(false);
    expect(data.has('pos.heldTransactions:tenant-1:branch-a:device-1')).toBe(false);
    expect(data.has('pos.heldTransactions:tenant-1:branch-b:device-1')).toBe(false);
    expect(data.has('offlineCredentials')).toBe(false);
    expect(data.get('sessionToken')).toBe('keep-me');
  });

  it('keeps held carts when clearHeldCart is omitted', async () => {
    const data = new Map<string, string>([['pos.heldTransactions', 'keep']]);
    vi.stubGlobal('window', {
      localStorage: {
        get length() {
          return data.size;
        },
        key: (index: number) => Array.from(data.keys())[index] ?? null,
        removeItem: (key: string) => {
          data.delete(key);
        },
      },
    });

    await clearLegacyOfflineState();

    expect(data.get('pos.heldTransactions')).toBe('keep');
  });
});
