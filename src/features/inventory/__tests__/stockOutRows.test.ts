import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock('@/core/auth/client', () => ({ apiFetch: apiFetchMock }));

import { fetchAllStockOutItems } from '../stockOutRows';

const jsonResponse = (payload: unknown) =>
  ({ ok: true, json: async () => payload }) as Response;

describe('fetchAllStockOutItems', () => {
  beforeEach(() => apiFetchMock.mockReset());

  it('loops every page of stock-out document items', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          items: [{ id: 'item-1' }],
          pagination: { page: 1, limit: 100, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          items: [{ id: 'item-2' }],
          pagination: { page: 2, limit: 100, total: 2, totalPages: 2 },
        }),
      );

    const items = await fetchAllStockOutItems('doc-1');

    expect(items.map((item) => item.id)).toEqual(['item-1', 'item-2']);
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    const first = String(apiFetchMock.mock.calls[0][0]);
    const second = String(apiFetchMock.mock.calls[1][0]);
    expect(first).toContain('/api/inventory/stock-out/doc-1?');
    expect(first).toContain('limit=100');
    expect(second).toContain('page=2');
  });
});
