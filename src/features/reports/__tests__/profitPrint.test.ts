import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock('@/core/auth/client', () => ({ apiFetch: apiFetchMock }));

import {
  buildProfitSheetHtml,
  fetchAllProfitProducts,
  fetchAllProfitShifts,
} from '../profitPrint';

const jsonResponse = (payload: unknown) =>
  ({ ok: true, json: async () => payload }) as Response;

const product = {
  productName: 'Aqua',
  sku: 'SKU-1',
  quantity: 2,
  revenue: 8000,
  cogs: 6000,
  grossProfit: 2000,
};

const shift = {
  closedAt: '2026-12-29T05:00:00.000Z',
  transactionCount: 1,
  totalRevenue: 8000,
  expectedCash: 8000,
  physicalCash: 8000,
  variance: 0,
  status: 'ok',
};

describe('profit print helpers', () => {
  beforeEach(() => apiFetchMock.mockReset());

  it('loops all product pages and preserves all-branch scope', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          items: [product],
          pagination: { page: 1, limit: 100, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          items: [{ ...product, sku: 'SKU-2' }],
          pagination: { page: 2, limit: 100, total: 2, totalPages: 2 },
        }),
      );

    const rows = await fetchAllProfitProducts({
      from: '2026-12-01',
      to: '2026-12-31',
      allBranches: true,
    });

    expect(rows.map((row) => row.sku)).toEqual(['SKU-1', 'SKU-2']);
    const first = new URL(String(apiFetchMock.mock.calls[0][0]), 'http://localhost').searchParams;
    expect(first.get('branchId')).toBe('all');
    expect(first.get('limit')).toBe('100');
  });

  it('uses a format-neutral error message when product export fetch fails', async () => {
    apiFetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({}),
    } as Response);

    await expect(
      fetchAllProfitProducts({
        from: '2026-12-01',
        to: '2026-12-31',
        allBranches: false,
      }),
    ).rejects.toThrow('Gagal memuat laporan laba. Coba lagi.');
  });

  it('loops all shift pages', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: [shift],
          pagination: { page: 1, limit: 100, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ ...shift, status: 'review' }],
          pagination: { page: 2, limit: 100, total: 2, totalPages: 2 },
        }),
      );

    const rows = await fetchAllProfitShifts({ allBranches: false });

    expect(rows.map((row) => row.status)).toEqual(['ok', 'review']);
    expect(String(apiFetchMock.mock.calls[0][0])).toContain('/api/reports/shift?');
  });

  it('escapes product names and renders every row', () => {
    const html = buildProfitSheetHtml({
      from: '2026-12-01',
      to: '2026-12-31',
      scopeLabel: 'Semua cabang',
      totalRevenue: 8000,
      totalRounding: 0,
      totalCOGS: 6000,
      grossProfit: 2000,
      grossMarginPct: '25',
      transactionCount: 1,
      products: [{ ...product, productName: '<img src=x onerror=alert(1)>' }],
      shifts: [shift],
    });

    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img');
    expect(html).toContain('SKU-1');
    expect(html).toContain('Riwayat tutup kasir');
  });
});
