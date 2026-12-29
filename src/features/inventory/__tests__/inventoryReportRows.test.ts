import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock('@/core/auth/client', () => ({ apiFetch: apiFetchMock }));

import { fetchAllInventoryReportRows } from '../inventoryReportRows';

const jsonResponse = (payload: unknown) =>
  ({ ok: true, json: async () => payload }) as Response;

describe('fetchAllInventoryReportRows', () => {
  beforeEach(() => apiFetchMock.mockReset());

  it('loops every page and preserves the all-branch scope', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          rows: [{ productId: 'p1' }],
          pagination: { page: 1, limit: 100, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          rows: [{ productId: 'p2' }],
          pagination: { page: 2, limit: 100, total: 2, totalPages: 2 },
        }),
      );

    const rows = await fetchAllInventoryReportRows({
      from: '2026-12-01',
      to: '2026-12-31',
      branchId: null,
    });

    expect(rows.map((row) => row.productId)).toEqual(['p1', 'p2']);
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    const first = new URL(String(apiFetchMock.mock.calls[0][0]), 'http://localhost').searchParams;
    const second = new URL(String(apiFetchMock.mock.calls[1][0]), 'http://localhost').searchParams;
    expect(first.get('page')).toBe('1');
    expect(second.get('page')).toBe('2');
    expect(first.get('limit')).toBe('100');
    expect(first.get('branchId')).toBe('all');
    expect(first.get('from')).toBe('2026-12-01');
  });
});
