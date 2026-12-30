'use client';

import { useEffect, useRef, useState, startTransition } from 'react';
import Link from 'next/link';
import { ClipboardCheck, Search } from 'lucide-react';
import { apiFetch } from '@/core/auth/client';
import { cn, formatIDR } from '@/shared/utils';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';
import { ExportMenu } from '@/shared/components/ExportMenu';
import type { ExportFormat } from '@/shared/export/browser';
import { useExportDocument } from '@/shared/export/useExportDocument';
import { fetchAllStockOverviewRows } from '@/features/inventory/stockOverviewRows';
import { buildStockOverviewExport } from '@/features/inventory/stockOverviewExport';

interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  categoryName: string | null;
  rack: string | null;
  available: number;
  reorderPoint: number;
  expiringDays: number;
}

interface StockListResponse {
  data: InventoryItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  summary: {
    totalValue: number;
    activeBatchCount: number;
    totalProducts: number;
    lowCount: number;
    expiryCount: number;
  };
  lowStockItems: Array<{
    id: string;
    name: string;
    sku: string;
    available: number;
    reorderPoint: number;
  }>;
}

type Filter = 'all' | 'low' | 'expiry';

export default function InventoryPage() {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [data, setData] = useState<StockListResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const { exporting, run } = useExportDocument();
  const lastKeyRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pendingAbortRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    startTransition(() => setPage(1));
  }, [filter]);

  useEffect(() => {
    const requestKey = `${page}|${pageSize}|${filter}|${debouncedSearch}|${tick}`;
    // StrictMode re-runs mount effects immediately; reuse the in-flight request.
    if (lastKeyRef.current === requestKey) {
      if (pendingAbortRef.current) {
        clearTimeout(pendingAbortRef.current);
        pendingAbortRef.current = null;
      }
      return;
    }
    lastKeyRef.current = requestKey;
    if (pendingAbortRef.current) {
      clearTimeout(pendingAbortRef.current);
      pendingAbortRef.current = null;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoading(true);
    setError(null);
    const params = new URLSearchParams({
      page: String(page),
      limit: String(pageSize),
      filter,
    });
    if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
    apiFetch(`/api/inventory/stock-list?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('Gagal memuat data stok');
        return res.json() as Promise<StockListResponse>;
      })
      .then((json) => setData(json))
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Gagal memuat data stok');
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => {
      // Defer abort so StrictMode's immediate same-key replay can cancel it.
      pendingAbortRef.current = setTimeout(() => {
        pendingAbortRef.current = null;
        if (!controller.signal.aborted) controller.abort();
      }, 0);
    };
  }, [page, pageSize, filter, debouncedSearch, tick]);

  const items = data?.data ?? [];
  const pagination = data?.pagination ?? { page: 1, limit: pageSize, total: 0, totalPages: 1 };
  const summary = data?.summary ?? {
    totalValue: 0,
    activeBatchCount: 0,
    totalProducts: 0,
    lowCount: 0,
    expiryCount: 0,
  };
  const lowItems = data?.lowStockItems ?? [];

  const isLow = (item: InventoryItem) => item.available <= item.reorderPoint;

  const getStatus = (item: InventoryItem) => {
    if (item.expiringDays < 0) return { chip: 'bg-[#fbe8e5] text-[#a52b22]', text: 'Batch kedaluwarsa' };
    if (isLow(item)) return { chip: 'bg-[#fdf0da] text-[#8a5300]', text: 'Menipis · di bawah reorder' };
    if (item.expiringDays <= 30) return { chip: 'bg-[#fdf0da] text-[#8a5300]', text: 'Akan kedaluwarsa' };
    return { chip: 'bg-[#e3f4e9] text-[#136b3f]', text: 'Aman' };
  };

  const counts = {
    all: summary.totalProducts,
    low: summary.lowCount,
    expiry: summary.expiryCount,
  };

  const tabKeys: Filter[] = ['all', 'low', 'expiry'];
  const handleTabKeyDown = (e: React.KeyboardEvent, currentIndex: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setFilter(tabKeys[(currentIndex + 1) % tabKeys.length]);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setFilter(tabKeys[(currentIndex - 1 + tabKeys.length) % tabKeys.length]);
    }
  };

  const reload = () => setTick((value) => value + 1);

  const exportReport = (format: ExportFormat) =>
    run(format, async () => {
      const snapshotFilter = filter;
      const snapshotSearch = debouncedSearch;
      const rows = await fetchAllStockOverviewRows({
        filter: snapshotFilter,
        search: snapshotSearch,
      });
      return buildStockOverviewExport({
        filter: snapshotFilter,
        search: snapshotSearch,
        rows,
      });
    });

  return (
    <div className="grid gap-6 min-w-0 [&>*]:min-w-0">
      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-[14px] border border-[#e8b4ae] bg-[#fbe8e5] px-4 py-3 text-[13px] text-[#a52b22]">
          <span>{error}</span>
          <button type="button" onClick={reload} className="rounded-[8px] border border-[#a52b22] px-3 py-1.5 text-xs font-semibold hover:bg-white/60">Coba lagi</button>
        </div>
      )}
      {/* KPIs */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
          <span className="text-xs text-[#5a6675]">Nilai persediaan (HPP)</span>
          <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{formatIDR(summary.totalValue)}</p>
          <span className="text-xs text-[#5a6675]">{summary.totalProducts} SKU aktif</span>
        </div>
        <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
          <span className="text-xs text-[#5a6675]">SKU di bawah reorder point</span>
          <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{summary.lowCount}</p>
          <span className={cn('text-xs', summary.lowCount > 0 ? 'text-[#8a5300]' : 'text-[#5a6675]')}>
            {summary.lowCount > 0 ? 'Perlu pesan ulang segera' : 'Semua SKU aman'}
          </span>
        </div>
        <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
          <span className="text-xs text-[#5a6675]">Kedaluwarsa ≤30 hari</span>
          <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{summary.expiryCount} SKU</p>
          <span className={cn('text-xs', summary.expiryCount > 0 ? 'text-[#a52b22]' : 'text-[#5a6675]')}>
            {summary.expiryCount > 0 ? 'Cek halaman Kedaluwarsa' : 'Tidak ada batch berisiko'}
          </span>
        </div>
        <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
          <span className="text-xs text-[#5a6675]">Batch stok aktif</span>
          <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{summary.activeBatchCount}</p>
          <span className="text-xs text-[#5a6675]">Batch dengan qty di atas nol</span>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_minmax(280px,340px)] gap-6 items-start">
        {/* Main Panel */}
        <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
          <div className="flex items-center justify-between gap-3 flex-wrap p-4 lg:p-5 border-b border-[#e2e6ec]">
            <div>
              <h2 className="m-0 text-[15px] font-semibold">Daftar stok cabang</h2>
              <p className="m-0 mt-1 text-xs text-[#5a6675]">
                Stok sistem per batch. Untuk menyamakan dengan rak, gunakan stok opname.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ExportMenu
                onExport={exportReport}
                disabled={!data || isLoading || Boolean(error)}
                busy={exporting !== null}
              />
              <Link
                href="/inventory/stock-count"
                className="inline-flex min-h-[40px] items-center gap-2 rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
              >
                <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                Stok opname
              </Link>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 flex-wrap p-4 lg:p-5 border-b border-[#e2e6ec]">
            {/* Tabs */}
            <div className="flex flex-wrap gap-1 p-1 bg-[#f7f8fa] rounded-[10px]" role="tablist">
              {[
                { key: 'all' as Filter, label: 'Semua', count: counts.all },
                { key: 'low' as Filter, label: 'Menipis', count: counts.low },
                { key: 'expiry' as Filter, label: 'Akan kedaluwarsa', count: counts.expiry },
              ].map((tab) => {
                const tabIndex = tabKeys.indexOf(tab.key);
                return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.key}
                  tabIndex={filter === tab.key ? 0 : -1}
                  onKeyDown={(e) => handleTabKeyDown(e, tabIndex)}
                  onClick={() => setFilter(tab.key)}
                  className={cn(
                    'flex items-center gap-2 min-h-[38px] px-3 text-[13px] font-medium rounded-[6px] cursor-pointer transition-colors',
                    filter === tab.key
                      ? 'bg-white text-[#182230] font-semibold shadow-sm'
                      : 'text-[#5a6675]'
                  )}
                >
                  {tab.label}
                  <span className={cn(
                    'px-1.5 py-0.5 rounded-full text-[11px]',
                    filter === tab.key ? 'bg-[#e2f2ee] text-[#0b564a]' : 'bg-[#e2e6ec] text-[#5a6675]'
                  )}>
                    {tab.count}
                  </span>
                </button>
                );
              })}
            </div>
            {/* Search */}
            <div className="relative min-w-[220px] flex-1 max-w-[340px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8a94a3]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau SKU…"
                className="w-full min-h-[42px] pl-9 pr-3 text-[15px] border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]"
              />
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px]">
              <thead>
                <tr className="bg-[#f7f8fa] text-xs uppercase tracking-wider text-[#5a6675]">
                  <th scope="col" className="text-left p-4 lg:px-5">Barang</th>
                  <th scope="col" className="text-right p-4 lg:px-5">Tersedia</th>
                  <th scope="col" className="text-right p-4 lg:px-5">Reorder</th>
                  <th scope="col" className="text-left p-4 lg:px-5">Status</th>
                  <th scope="col" className="text-right p-4 lg:px-5">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && !data ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-left text-sm text-[#5a6675] sm:text-center">Memuat data stok…</td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-left text-sm text-[#5a6675] sm:text-center">
                      {search.trim() || filter !== 'all' ? 'Tidak ada SKU yang cocok.' : 'Belum ada produk berstok.'}
                    </td>
                  </tr>
                ) : items.map((item) => {
                  const status = getStatus(item);

                  return (
                    <tr key={item.id} className="border-b border-[#e2e6ec] min-h-[52px]">
                      <td className="p-4 lg:px-5">
                        <p className="m-0 text-[13px] font-semibold">{item.name}</p>
                        <p className="m-0 mt-0.5 text-xs text-[#5a6675]">
                          {item.sku} · {item.categoryName ?? 'Tanpa kategori'}
                          {item.rack ? ` · Rak ${item.rack}` : ''}
                        </p>
                      </td>
                      <td className="p-4 lg:px-5 text-right text-[13px] tabular-nums">{item.available}</td>
                      <td className="p-4 lg:px-5 text-right text-[13px] tabular-nums text-[#5a6675]">{item.reorderPoint}</td>
                      <td className="p-4 lg:px-5">
                        <span className={cn('px-2 py-1 rounded-full text-xs font-medium', status.chip)}>
                          {status.text}
                        </span>
                      </td>
                      <td className="p-4 lg:px-5 text-right">
                        <Link
                          href="/inventory/stock-count"
                          className="inline-flex min-h-[36px] items-center px-3 text-xs font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
                          aria-label={`Hitung stok ${item.name}`}
                        >
                          Hitung
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={pagination.page}
            pageSize={pageSize}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </section>

        {/* Sidebar */}
        <aside className="grid gap-4 content-start">
          {/* Low Stock Alerts */}
          <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
              <h2 className="m-0 text-[15px] font-semibold">Peringatan stok menipis</h2>
              <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#fdf0da] text-[#8a5300]">{summary.lowCount} SKU</span>
            </div>
            <div className="p-4 lg:p-5">
              {lowItems.length === 0 ? (
                <p className="text-sm text-[#5a6675]">Semua SKU berada di atas titik pemesanan ulang.</p>
              ) : (
                <ul className="grid gap-2 list-none m-0 p-0">
                  {lowItems.map((item) => {
                    const suggested = Math.max(item.reorderPoint * 2 - item.available, item.reorderPoint);
                    return (
                      <li key={item.id} className="flex items-center justify-between gap-2 p-3 border border-[#e2e6ec] rounded-[10px] bg-[#f7f8fa]">
                        <div>
                          <strong className="text-[13px]">{item.name}</strong>
                          <p className="m-0 text-xs text-[#5a6675]">Sisa {item.available} dari reorder {item.reorderPoint}</p>
                        </div>
                        <span className="text-[13px] font-semibold text-[#0b564a] tabular-nums">Pesan {suggested} pcs</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </aside>
      </div>

    </div>
  );
}
