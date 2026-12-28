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
import { buildPriceHistoryCsv } from '@/features/reports/priceHistoryCsv';

interface PriceHistoryRow {
  id: string;
  changedAt: string;
  productId: string;
  productName: string;
  productSku: string;
  branchName: string | null;
  oldPrice: number;
  newPrice: number;
  source: string;
  referenceLabel: string | null;
  changedBy: string | null;
}

interface PriceHistoryResponse {
  from: string;
  to: string;
  branchId: string | null;
  data: PriceHistoryRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const SOURCE_LABEL: Record<string, string> = {
  create: 'Awal',
  edit: 'Edit',
  inbound: 'Inbound',
};

const SOURCE_BADGE: Record<string, string> = {
  create: 'bg-[#e8eef7] text-[#12507f]',
  edit: 'bg-[#fdf0da] text-[#8a5300]',
  inbound: 'bg-[#e3f4e9] text-[#136b3f]',
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function PriceHistoryReportPage() {
  useRequireAuth(['owner']);
  const sessionInfo = getSessionInfo();

  const [initialRange] = useState(() => defaultReportRange());
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [branchScope, setBranchScope] = useState<'current' | 'all'>('current');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [data, setData] = useState<PriceHistoryResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [tick, setTick] = useState(0);
  const latestKeyRef = useRef(`${from}|${to}|${branchScope}|${debouncedSearch}`);

  useEffect(() => {
    latestKeyRef.current = `${from}|${to}|${branchScope}|${debouncedSearch}`;
  }, [from, to, branchScope, debouncedSearch]);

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
    });
    if (branchScope === 'all') qs.set('branchId', 'all');
    if (debouncedSearch) qs.set('q', debouncedSearch);
    apiFetch(`/api/reports/price-history?${qs.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('Non-OK response');
        return res.json() as Promise<PriceHistoryResponse>;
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
  }, [from, to, branchScope, debouncedSearch, page, pageSize, tick]);

  if (sessionInfo?.role !== 'owner') return null;

  const rows = data?.data ?? [];
  const pagination = data?.pagination ?? { page: 1, limit: pageSize, total: 0, totalPages: 1 };

  const exportCsv = async () => {
    if (!data || isError || isExporting) return;
    const snapshotKey = `${from}|${to}|${branchScope}|${debouncedSearch}`;
    const exportFrom = data.from;
    const exportTo = data.to;
    setIsExporting(true);
    try {
      const allRows: PriceHistoryRow[] = [];
      let pageNo = 1;
      let totalPages = 1;
      do {
        const qs = new URLSearchParams({
          from: exportFrom,
          to: exportTo,
          page: String(pageNo),
          limit: '100',
        });
        if (data.branchId === null) qs.set('branchId', 'all');
        if (debouncedSearch) qs.set('q', debouncedSearch);
        const res = await apiFetch(`/api/reports/price-history?${qs.toString()}`);
        if (!res.ok) throw new Error('export failed');
        const chunk = (await res.json()) as PriceHistoryResponse;
        allRows.push(...chunk.data);
        totalPages = chunk.pagination.totalPages;
        pageNo += 1;
      } while (pageNo <= totalPages);
      if (latestKeyRef.current !== snapshotKey) return;
      const csv = buildPriceHistoryCsv(exportFrom, exportTo, allRows);
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `history-harga-jual-${exportFrom}-${exportTo}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Gagal mengekspor CSV. Coba lagi.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="grid gap-6">
      <span className="sr-only" role="status">{isLoading ? 'Memuat data…' : ''}</span>

      {/* Actions: branch scope, date range, search, CSV */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 p-1 bg-[#f7f8fa] rounded-[10px]">
            <button
              type="button"
              onClick={() => {
                if (branchScope === 'current') return;
                setBranchScope('current');
                setPage(1);
                setData(null);
                setIsLoading(true);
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
                setPage(1);
                setData(null);
                setIsLoading(true);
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
                setPage(1);
                setData(null);
                setIsLoading(true);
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
                setPage(1);
                setData(null);
                setIsLoading(true);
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
            <span>Gagal memuat history harga jual. Periksa koneksi internet dan coba lagi.</span>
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

      {/* History table */}
      <section aria-busy={isLoading} className="bg-white border border-[#e2e6ec] rounded-[14px]">
        <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
          <h2 className="m-0 text-[15px] font-semibold">Perubahan harga jual</h2>
          <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#f7f8fa] text-[#5a6675]">
            {pagination.total} perubahan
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
            <p className="m-0">Belum ada perubahan harga pada periode ini.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-[13px]">
              <caption className="sr-only">Tabel history harga jual</caption>
              <thead>
                <tr className="text-xs uppercase tracking-wider text-[#5a6675] bg-[#f7f8fa]">
                  <th scope="col" className="text-left p-3">Tanggal</th>
                  <th scope="col" className="text-left p-3">Produk</th>
                  <th scope="col" className="text-left p-3">Cabang</th>
                  <th scope="col" className="text-right p-3">Harga Lama</th>
                  <th scope="col" className="text-right p-3">Harga Baru</th>
                  <th scope="col" className="text-right p-3">Selisih</th>
                  <th scope="col" className="text-left p-3">Sumber</th>
                  <th scope="col" className="text-left p-3">Oleh</th>
                  <th scope="col" className="text-left p-3">Referensi</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const diff = row.newPrice - row.oldPrice;
                  const pct = row.oldPrice > 0 ? (diff / row.oldPrice) * 100 : null;
                  return (
                    <tr key={row.id} className="border-b border-[#e2e6ec]">
                      <td className="p-3 whitespace-nowrap tabular-nums">{formatDateTime(row.changedAt)}</td>
                      <td className="p-3">
                        <span className="font-semibold">{row.productName}</span>
                        <span className="block text-xs text-[#5a6675] font-mono">{row.productSku}</span>
                      </td>
                      <td className="p-3 text-[#5a6675]">{row.branchName ?? 'Global'}</td>
                      <td className="p-3 text-right tabular-nums">{formatIDR(row.oldPrice)}</td>
                      <td className="p-3 text-right tabular-nums font-semibold">{formatIDR(row.newPrice)}</td>
                      <td className="p-3 text-right tabular-nums whitespace-nowrap">
                        <span className={diff > 0 ? 'text-[#136b3f]' : diff < 0 ? 'text-[#a52b22]' : 'text-[#5a6675]'}>
                          {diff === 0 ? '—' : `${diff > 0 ? '+' : '−'}${formatIDR(Math.abs(diff))}`}
                        </span>
                        {pct !== null && diff !== 0 && (
                          <span className="block text-xs text-[#5a6675]">
                            {pct > 0 ? '+' : '−'}{Math.abs(pct).toFixed(1).replace('.', ',')}%
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        <span className={cn('inline-flex px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap', SOURCE_BADGE[row.source] ?? 'bg-[#f7f8fa] text-[#5a6675]')}>
                          {SOURCE_LABEL[row.source] ?? row.source}
                        </span>
                      </td>
                      <td className="p-3 text-[#5a6675]">{row.changedBy ?? '—'}</td>
                      <td className="p-3 text-[#5a6675]">{row.referenceLabel ?? '—'}</td>
                    </tr>
                  );
                })}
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
