import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock('@/core/auth/client', () => ({ apiFetch: apiFetchMock }));

import { fetchAllStockCountRows } from '../stockCountRows';

const jsonResponse = (payload: unknown) =>
  ({ ok: true, json: async () => payload }) as Response;

describe('fetchAllStockCountRows', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it('loops through every page with the same export filters', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ key: 'batch:1' }],
          pagination: { page: 1, limit: 100, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ key: 'batch:2' }],
          pagination: { page: 2, limit: 100, total: 2, totalPages: 2 },
        }),
      );

    const rows = await fetchAllStockCountRows({
      search: 'aqua',
      categoryId: 'cat-1',
      rack: 'A1',
    });

    expect(rows.map((row) => row.key)).toEqual(['batch:1', 'batch:2']);
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    const first = new URL(String(apiFetchMock.mock.calls[0][0]), 'http://localhost').searchParams;
    const second = new URL(String(apiFetchMock.mock.calls[1][0]), 'http://localhost').searchParams;
    expect(first.get('page')).toBe('1');
    expect(second.get('page')).toBe('2');
    expect(first.get('limit')).toBe('100');
    expect(first.get('includeEmpty')).toBe('1');
    expect(first.get('search')).toBe('aqua');
    expect(first.get('categoryId')).toBe('cat-1');
    expect(first.get('rack')).toBe('A1');
  });
});
