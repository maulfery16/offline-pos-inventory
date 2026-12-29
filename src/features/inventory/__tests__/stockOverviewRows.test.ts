import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock('@/core/auth/client', () => ({ apiFetch: apiFetchMock }));

import { fetchAllStockOverviewRows } from '../stockOverviewRows';

const jsonResponse = (payload: unknown) =>
  ({ ok: true, json: async () => payload }) as Response;

describe('fetchAllStockOverviewRows', () => {
  beforeEach(() => apiFetchMock.mockReset());

  it('loops every stock-list page with the active filter and search', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: 'p1', sku: 'SKU-1' }],
          pagination: { page: 1, limit: 100, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: 'p2', sku: 'SKU-2' }],
          pagination: { page: 2, limit: 100, total: 2, totalPages: 2 },
        }),
      );

    const rows = await fetchAllStockOverviewRows({ filter: 'low', search: 'aqua' });

    expect(rows.map((row) => row.id)).toEqual(['p1', 'p2']);
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    const first = new URL(String(apiFetchMock.mock.calls[0][0]), 'http://localhost').searchParams;
    const second = new URL(String(apiFetchMock.mock.calls[1][0]), 'http://localhost').searchParams;
    expect(first.get('page')).toBe('1');
    expect(second.get('page')).toBe('2');
    expect(first.get('limit')).toBe('100');
    expect(first.get('filter')).toBe('low');
    expect(first.get('search')).toBe('aqua');
  });

  it('omits blank search and throws on a failed page', async () => {
    apiFetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [],
        pagination: { page: 1, limit: 100, total: 0, totalPages: 1 },
      }),
    );
    await fetchAllStockOverviewRows({ filter: 'all', search: '   ' });
    const params = new URL(String(apiFetchMock.mock.calls[0][0]), 'http://localhost').searchParams;
    expect(params.has('search')).toBe(false);
    expect(params.get('filter')).toBe('all');

    apiFetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({}) } as Response);
    await expect(
      fetchAllStockOverviewRows({ filter: 'expiry', search: '' }),
    ).rejects.toThrow('Gagal memuat data stok untuk ekspor');
  });
});
