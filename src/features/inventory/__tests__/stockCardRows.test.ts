import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock('@/core/auth/client', () => ({ apiFetch: apiFetchMock }));

import { fetchAllStockCardMovements } from '../stockCardRows';

const jsonResponse = (payload: unknown) =>
  ({ ok: true, json: async () => payload }) as Response;

describe('fetchAllStockCardMovements', () => {
  beforeEach(() => apiFetchMock.mockReset());

  it('keeps page order for date-ranged stock cards', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          movements: [{ id: 'oldest' }],
          pagination: { page: 1, limit: 100, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          movements: [{ id: 'newer' }],
          pagination: { page: 2, limit: 100, total: 2, totalPages: 2 },
        }),
      );

    const rows = await fetchAllStockCardMovements({
      productId: 'p1',
      from: '2026-12-01',
      to: '2026-12-31',
    });

    expect(rows.map((row) => row.id)).toEqual(['oldest', 'newer']);
    const first = new URL(String(apiFetchMock.mock.calls[0][0]), 'http://localhost').searchParams;
    const second = new URL(String(apiFetchMock.mock.calls[1][0]), 'http://localhost').searchParams;
    expect(first.get('productId')).toBe('p1');
    expect(first.get('limit')).toBe('100');
    expect(second.get('page')).toBe('2');
  });

  it('reverses page chunks for un-ranged stock cards (API returns newest page first)', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          movements: [{ id: 'latest' }],
          pagination: { page: 1, limit: 100, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          movements: [{ id: 'earlier' }],
          pagination: { page: 2, limit: 100, total: 2, totalPages: 2 },
        }),
      );

    const rows = await fetchAllStockCardMovements({
      productId: 'p1',
      from: '',
      to: '',
    });

    expect(rows.map((row) => row.id)).toEqual(['earlier', 'latest']);
  });
});
