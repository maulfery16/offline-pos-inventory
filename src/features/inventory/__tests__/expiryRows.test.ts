import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock('@/core/auth/client', () => ({ apiFetch: apiFetchMock }));

import { fetchAllExpiryExportData } from '../expiryRows';

const jsonResponse = (payload: unknown) =>
  ({ ok: true, json: async () => payload }) as Response;

describe('fetchAllExpiryExportData', () => {
  beforeEach(() => apiFetchMock.mockReset());

  it('loops main and blocked pages with the active range and sort', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: 'b1', productName: 'Gula' }],
          pagination: { page: 1, limit: 100, total: 2, totalPages: 2 },
          blockedBatches: [{ id: 'x1', productName: 'Teh' }],
          blockedPagination: { page: 1, limit: 100, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: 'b2', productName: 'Kopi' }],
          pagination: { page: 2, limit: 100, total: 2, totalPages: 2 },
          blockedBatches: [{ id: 'x2', productName: 'Susu' }],
          blockedPagination: { page: 2, limit: 100, total: 2, totalPages: 2 },
        }),
      );

    const result = await fetchAllExpiryExportData({ range: '14', sort: 'value' });

    expect(result.rows.map((row) => row.id)).toEqual(['b1', 'b2']);
    expect(result.blocked.map((row) => row.id)).toEqual(['x1', 'x2']);
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    const first = new URL(String(apiFetchMock.mock.calls[0][0]), 'http://localhost').searchParams;
    const second = new URL(String(apiFetchMock.mock.calls[1][0]), 'http://localhost').searchParams;
    expect(first.get('page')).toBe('1');
    expect(second.get('page')).toBe('2');
    expect(first.get('limit')).toBe('100');
    expect(first.get('range')).toBe('14');
    expect(first.get('sort')).toBe('value');
    expect(first.get('blockedPage')).toBe('1');
    expect(first.get('blockedLimit')).toBe('100');
  });

  it('fetches extra blocked pages when there are fewer main batch pages', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: 'b1' }],
          pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
          blockedBatches: [{ id: 'x1' }],
          blockedPagination: { page: 1, limit: 100, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [],
          pagination: { page: 1, limit: 1, total: 1, totalPages: 1 },
          blockedBatches: [{ id: 'x2' }],
          blockedPagination: { page: 2, limit: 100, total: 2, totalPages: 2 },
        }),
      );

    const result = await fetchAllExpiryExportData({ range: 'all', sort: 'fefo' });

    expect(result.rows.map((row) => row.id)).toEqual(['b1']);
    expect(result.blocked.map((row) => row.id)).toEqual(['x1', 'x2']);
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    const extra = new URL(String(apiFetchMock.mock.calls[1][0]), 'http://localhost').searchParams;
    expect(extra.get('page')).toBe('1');
    expect(extra.get('limit')).toBe('1');
    expect(extra.get('blockedPage')).toBe('2');
    expect(extra.get('blockedLimit')).toBe('100');
  });

  it('throws a clear error on a failed page', async () => {
    apiFetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({}) } as Response);
    await expect(
      fetchAllExpiryExportData({ range: '7', sort: 'fefo' }),
    ).rejects.toThrow('Gagal memuat data kedaluwarsa untuk ekspor');
  });
});
