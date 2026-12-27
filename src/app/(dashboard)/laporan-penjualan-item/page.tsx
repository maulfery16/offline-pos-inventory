'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Download, Info, RefreshCw } from 'lucide-react';
import { cn, formatIDR } from '@/shared/utils';
import { apiFetch, getSessionInfo } from '@/core/auth/client';
import { useRequireAuth } from '@/core/auth/useRequireAuth';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';
import { applyDateChange, defaultReportRange } from '@/features/reports/reportRange';
import { buildSalesByItemCsv } from '@/features/reports/salesByItemCsv';

type SortKey = 'revenue' | 'qty' | 'profit';

interface SalesByItemRow {
  productId: string;
  sku: string;
  productName: string;
  qty: number;
  transactionCount: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  marginPct: number;
}

interface SalesByItemResponse {
  from: string;
  to: string;
  branchId: string | null;
  summary: {
    productCount: number;
    totalQty: number;
    totalRevenue: number;
    totalCogs: number;
    totalGrossProfit: number;
    transactionCount: number;
  };
  data: SalesByItemRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: 'revenue', label: 'Penjualan tertinggi' },
  { key: 'qty', label: 'Qty terbanyak' },
  { key: 'profit', label: 'Laba tertinggi' },
];

export default function LaporanPenjualanItemPage() {
  useRequireAuth(['owner']);
  const sessionInfo = getSessionInfo();

  const [initialRange] = useState(() => defaultReportRange());
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [branchScope, setBranchScope] = useState<'current' | 'all'>('current');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sort, setSort] = useState<SortKey>('revenue');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [data, setData] = useState<SalesByItemResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [tick, setTick] = useState(0);
  const latestKeyRef = useRef(`${from}|${to}|${branchScope}|${debouncedSearch}|${sort}`);

  useEffect(() => {
    latestKeyRef.current = `${from}|${to}|${branchScope}|${debouncedSearch}|${sort}`;
  }, [from, to, branchScope, debouncedSearch, sort]);

  useEffect(() => {
    const value = search.trim();
    if (value === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(value);
      setPage(1);
      setData(null);
      setIsLoading(true);
    }, 350);
    return () => clearTimeout(timer);
  }, [search, debouncedSearch]);

  useEffect(() => {
    if (sessionInfo?.role !== 'owner' || !from || !to) return;
    const controller = new AbortController();
    setIsLoading(true);
    setIsError(false);
    const qs = new URLSearchParams({
      from,
      to,
      page: String(page),
      limit: String(pageSize),
      sort,
      order: 'desc',
    });
    if (branchScope === 'all') qs.set('branchId', 'all');
    if (debouncedSearch) qs.set('q', debouncedSearch);
    apiFetch(`/api/reports/sales-by-item?${qs.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('Non-OK response');
        return res.json() as Promise<SalesByItemResponse>;
      })
      .then((json) => {
        if (!controller.signal.aborted) setData(json);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setData(null);
        setIsError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, branchScope, debouncedSearch, sort, page, pageSize, tick]);

  if (sessionInfo?.role !== 'owner') return null;

  const summary = data?.summary;
  const rows = data?.data ?? [];
  const pagination = data?.pagination ?? { page: 1, limit: pageSize, total: 0, totalPages: 1 };

  const resetAndLoad = () => {
    setPage(1);
    setData(null);
    setIsLoading(true);
  };

  const exportCsv = async () => {
    if (!data || isError || isExporting) return;
    const snapshotKey = `${from}|${to}|${branchScope}|${debouncedSearch}|${sort}`;
    const exportFrom = data.from;
    const exportTo = data.to;
    setIsExporting(true);
    try {
      const allRows: SalesByItemRow[] = [];
      let pageNo = 1;
      let totalPages = 1;
      do {
        const qs = new URLSearchParams({
          from: exportFrom,
          to: exportTo,
          page: String(pageNo),
          limit: '100',
          sort,
          order: 'desc',
        });
        if (data.branchId === null) qs.set('branchId', 'all');
        if (debouncedSearch) qs.set('q', debouncedSearch);
        const res = await apiFetch(`/api/reports/sales-by-item?${qs.toString()}`);
        if (!res.ok) throw new Error('export failed');
        const chunk = (await res.json()) as SalesByItemResponse;
        allRows.push(...chunk.data);
        totalPages = chunk.pagination.totalPages;
        pageNo += 1;
      } while (pageNo <= totalPages);
      if (latestKeyRef.current !== snapshotKey) return;
      const csv = buildSalesByItemCsv(exportFrom, exportTo, data.summary, allRows);
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `laporan-penjualan-item-${exportFrom}-${exportTo}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Gagal mengekspor CSV. Coba lagi.');
    } finally {
      setIsExporting(false);
    }
  };

  const kpiCards = [
    { label: 'Qty terjual', value: String(summary?.totalQty ?? 0), sub: 'Satuan dasar' },
    { label: 'Penjualan', value: formatIDR(summary?.totalRevenue ?? 0), sub: 'Setelah diskon baris' },
    { label: 'HPP', value: formatIDR(summary?.totalCogs ?? 0), sub: 'HPP aktual batch FEFO' },
    { label: 'Laba kotor', value: formatIDR(summary?.totalGrossProfit ?? 0), sub: 'Penjualan − HPP' },
    {
      label: 'Item terjual',
      value: String(summary?.productCount ?? 0),
      sub: `${summary?.transactionCount ?? 0} transaksi`,
    },
  ];

  return (
    <div className="grid gap-6">
      <span className="sr-only" role="status">{isLoading ? 'Memuat data…' : ''}</span>

      {/* Actions: branch scope, date range, search, sort, CSV */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 p-1 bg-[#f7f8fa] rounded-[10px]">
            <button
              type="button"
              onClick={() => {
                if (branchScope === 'current') return;
                setBranchScope('current');
                resetAndLoad();
              }}
              aria-pressed={branchScope === 'current'}
              className={cn('min-h-[34px] px-3 text-xs font-medium rounded-[6px] cursor-pointer', branchScope === 'current' ? 'bg-white text-[#182230] font-semibold shadow-sm' : 'text-[#5a6675]')}
            >
              Cabang ini
            </button>
            <button
              type="button"
              onClick={() => {
                if (branchScope === 'all') return;
                setBranchScope('all');
                resetAndLoad();
              }}
              aria-pressed={branchScope === 'all'}
              className={cn('min-h-[34px] px-3 text-xs font-medium rounded-[6px] cursor-pointer', branchScope === 'all' ? 'bg-white text-[#182230] font-semibold shadow-sm' : 'text-[#5a6675]')}
            >
              Semua cabang
            </button>
          </div>
          <label className="flex items-center gap-2 text-[13px] text-[#5a6675]">
            Dari
            <input
              type="date"
              required
              value={from}
              onChange={(e) => {
                const next = applyDateChange({ from, to }, 'from', e.target.value);
                if (!next) return;
                setFrom(next.from);
                setTo(next.to);
                resetAndLoad();
              }}
              className="min-h-[40px] px-3 text-[13px] border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]"
            />
          </label>
          <label className="flex items-center gap-2 text-[13px] text-[#5a6675]">
            Sampai
            <input
              type="date"
              required
              value={to}
              onChange={(e) => {
                const next = applyDateChange({ from, to }, 'to', e.target.value);
                if (!next) return;
                setFrom(next.from);
                setTo(next.to);
                resetAndLoad();
              }}
              className="min-h-[40px] px-3 text-[13px] border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]"
            />
          </label>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau SKU produk…"
            aria-label="Cari produk"
            className="min-h-[40px] w-56 max-w-full px-3 text-[13px] border border-[#cbd2dc] rounded-[10px] bg-white focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]"
          />
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as SortKey);
              resetAndLoad();
            }}
            aria-label="Urutkan laporan"
            className="min-h-[40px] px-3 text-[13px] border border-[#cbd2dc] rounded-[10px] bg-white focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.key} value={option.key}>{option.label}</option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={() => void exportCsv()}
          disabled={!data || isLoading || isError || isExporting}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3 text-[13px] font-medium bg-white border border-[#cbd2dc] rounded-[8px] hover:border-[#0f6d5f] disabled:opacity-50 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> {isExporting ? 'Mengekspor…' : 'Ekspor CSV'}
        </button>
      </div>

      {isError && !isLoading && (
        <div role="alert" className="flex items-center justify-between gap-3 p-4 rounded-[10px] bg-[#fdf0da] text-[#8a5300] text-[13px]">
          <div className="flex gap-2">
            <Info className="w-4 h-4 flex-none mt-0.5" />
            <span>Gagal memuat laporan penjualan per item. Periksa koneksi internet dan coba lagi.</span>
          </div>
          <button
            type="button"
            onClick={() => setTick((value) => value + 1)}
            className="flex items-center gap-1.5 min-h-[34px] px-3 text-[13px] font-medium bg-white border border-[#e2c07a] rounded-[8px] hover:bg-[#fdf8ee] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Coba lagi
          </button>
        </div>
      )}

      {/* KPI cards */}
      <section aria-busy={isLoading} className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
        {isLoading && !data
          ? [1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white animate-pulse">
                <div className="h-3 w-20 bg-[#e2e6ec] rounded mb-3" />
                <div className="h-7 w-28 bg-[#e2e6ec] rounded" />
              </div>
            ))
          : kpiCards.map((card) => (
              <div key={card.label} className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
                <span className="text-xs text-[#5a6675]">{card.label}</span>
                <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{card.value}</p>
                <span className="text-xs text-[#5a6675]">{card.sub}</span>
              </div>
            ))}
      </section>

      {/* Table */}
      <section aria-busy={isLoading} className="bg-white border border-[#e2e6ec] rounded-[14px]">
        <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
          <h2 className="m-0 text-[15px] font-semibold">Penjualan per item</h2>
          <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#f7f8fa] text-[#5a6675]">
            {pagination.total} item
          </span>
        </div>

        {isLoading ? (
          <div className="p-4 grid gap-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 bg-[#f7f8fa] rounded-[8px] animate-pulse" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 p-8 text-[13px] text-[#5a6675]">
            <Info className="w-5 h-5" />
            <p className="m-0">Belum ada penjualan pada periode ini.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[13px]">
              <caption className="sr-only">Tabel laporan penjualan per item</caption>
              <thead>
                <tr className="text-xs uppercase tracking-wider text-[#5a6675] bg-[#f7f8fa]">
                  <th scope="col" className="text-left p-3">SKU</th>
                  <th scope="col" className="text-left p-3">Produk</th>
                  <th scope="col" className="text-right p-3">Qty</th>
                  <th scope="col" className="text-right p-3">Transaksi</th>
                  <th scope="col" className="text-right p-3">Penjualan</th>
                  <th scope="col" className="text-right p-3">HPP</th>
                  <th scope="col" className="text-right p-3">Laba Kotor</th>
                  <th scope="col" className="text-right p-3">Margin</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.productId} className="border-b border-[#e2e6ec]">
                    <td className="p-3 font-mono text-xs">{row.sku}</td>
                    <td className="p-3 font-semibold">{row.productName}</td>
                    <td className="p-3 text-right tabular-nums">{row.qty}</td>
                    <td className="p-3 text-right tabular-nums">{row.transactionCount}</td>
                    <td className="p-3 text-right tabular-nums">{formatIDR(row.revenue)}</td>
                    <td className="p-3 text-right tabular-nums">{formatIDR(row.cogs)}</td>
                    <td className="p-3 text-right tabular-nums">{formatIDR(row.grossProfit)}</td>
                    <td className="p-3 text-right tabular-nums">
                      {row.marginPct.toFixed(1).replace('.', ',')}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && pagination.total > 0 && (
          <TablePagination
            page={page}
            pageSize={pageSize}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
              setData(null);
              setIsLoading(true);
            }}
          />
        )}
      </section>
    </div>
  );
}
