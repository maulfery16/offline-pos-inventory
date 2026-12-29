import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock('@/core/auth/client', () => ({ apiFetch: apiFetchMock }));

import { fetchAllTransactionRows } from '../transactionHistoryRows';

const jsonResponse = (payload: unknown) =>
  ({ ok: true, json: async () => payload }) as Response;

describe('fetchAllTransactionRows', () => {
  beforeEach(() => apiFetchMock.mockReset());

  it('loops every page with the current filters and max page size', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: 't1', receiptNumber: 'TRX-1' }],
          pagination: { page: 1, limit: 200, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: 't2', receiptNumber: 'TRX-2' }],
          pagination: { page: 2, limit: 200, total: 2, totalPages: 2 },
        }),
      );

    const rows = await fetchAllTransactionRows({
      from: '2026-12-01',
      to: '2026-12-31',
      search: 'aqua',
      allBranches: true,
    });

    expect(rows.map((row) => row.id)).toEqual(['t1', 't2']);
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    const first = new URL(String(apiFetchMock.mock.calls[0][0]), 'http://localhost').searchParams;
    const second = new URL(String(apiFetchMock.mock.calls[1][0]), 'http://localhost').searchParams;
    expect(first.get('page')).toBe('1');
    expect(second.get('page')).toBe('2');
    expect(first.get('limit')).toBe('200');
    expect(first.get('from')).toBe('2026-12-01');
    expect(first.get('to')).toBe('2026-12-31');
    expect(first.get('search')).toBe('aqua');
    expect(first.get('branchId')).toBe('all');
  });

  it('omits empty filters and branch scope for the current branch', async () => {
    apiFetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [],
        pagination: { page: 1, limit: 200, total: 0, totalPages: 1 },
      }),
    );

    await fetchAllTransactionRows({ from: '', to: '', search: '  ', allBranches: false });

    const params = new URL(String(apiFetchMock.mock.calls[0][0]), 'http://localhost').searchParams;
    expect(params.has('from')).toBe(false);
    expect(params.has('to')).toBe(false);
    expect(params.has('search')).toBe(false);
    expect(params.has('branchId')).toBe(false);
  });
});
