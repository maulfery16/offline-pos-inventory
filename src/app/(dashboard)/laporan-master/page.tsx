'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Download, Info, RefreshCw } from 'lucide-react';
import { cn, formatIDR } from '@/shared/utils';
import { apiFetch, getSessionInfo } from '@/core/auth/client';
import { useRequireAuth } from '@/core/auth/useRequireAuth';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';
import { wibDate } from '@/features/reports/reportRange';
import {
  buildMasterCsv,
  type MasterCustomerRow,
  type MasterProductRow,
  type MasterSupplierRow,
  type MasterType,
} from '@/features/reports/masterCsv';

type ProductRow = MasterProductRow & { id: string };
type SupplierRow = MasterSupplierRow & { id: string };
type CustomerRow = MasterCustomerRow & { id: string };
type MasterRow = ProductRow | SupplierRow | CustomerRow;

interface MasterResponse {
  type: MasterType;
  counts: { products: number; suppliers: number; customers: number };
  summary: { totalStock: number; totalStockValue: number };
  data: MasterRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const TABS: Array<{ key: MasterType; label: string }> = [
  { key: 'products', label: 'Produk' },
  { key: 'suppliers', label: 'Supplier' },
  { key: 'customers', label: 'Pelanggan' },
];

export default function LaporanMasterPage() {
  useRequireAuth(['owner']);
  const sessionInfo = getSessionInfo();

  const [type, setType] = useState<MasterType>('products');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [data, setData] = useState<MasterResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [tick, setTick] = useState(0);
  const latestKeyRef = useRef(`${type}|${debouncedSearch}`);

  useEffect(() => {
    latestKeyRef.current = `${type}|${debouncedSearch}`;
  }, [type, debouncedSearch]);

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
    if (sessionInfo?.role !== 'owner') return;
    const controller = new AbortController();
    setIsLoading(true);
    setIsError(false);
    const qs = new URLSearchParams({
      type,
      page: String(page),
      limit: String(pageSize),
    });
    if (debouncedSearch.trim()) qs.set('q', debouncedSearch.trim());
    apiFetch(`/api/reports/master?${qs.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('Non-OK response');
        return res.json() as Promise<MasterResponse>;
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
  }, [type, debouncedSearch, page, pageSize, tick]);

  if (sessionInfo?.role !== 'owner') return null;

  const rows = data?.data ?? [];
  const pagination = data?.pagination ?? { page: 1, limit: pageSize, total: 0, totalPages: 1 };

  const exportCsv = async () => {
    if (!data || isError || isExporting) return;
    const exportType = type;
    const exportQ = debouncedSearch.trim();
    const snapshotKey = `${exportType}|${exportQ}`;
    setIsExporting(true);
    try {
      const allRows: MasterRow[] = [];
      let pageNo = 1;
      let totalPages = 1;
      do {
        const qs = new URLSearchParams({ type: exportType, page: String(pageNo), limit: '100' });
        if (exportQ) qs.set('q', exportQ);
        const res = await apiFetch(`/api/reports/master?${qs.toString()}`);
        if (!res.ok) throw new Error('export failed');
        const chunk = (await res.json()) as MasterResponse;
        allRows.push(...chunk.data);
        totalPages = chunk.pagination.totalPages;
        pageNo += 1;
      } while (pageNo <= totalPages);
      if (latestKeyRef.current !== snapshotKey) return;
      const csv = buildMasterCsv(exportType, allRows);
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `laporan-master-${exportType}-${wibDate(Date.now())}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Gagal mengekspor CSV. Coba lagi.');
    } finally {
      setIsExporting(false);
    }
  };

  const emptyRow = (span: number) => (
    <tr>
      <td colSpan={span} className="p-8 text-center text-[13px] text-[#5a6675]">
        Tidak ada data untuk pencarian ini.
      </td>
    </tr>
  );

  return (
    <div className="grid gap-6">
      <span className="sr-only" role="status">{isLoading ? 'Memuat data…' : ''}</span>
      {/* Actions: tabs, search, CSV */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Jenis laporan master" className="flex gap-1 p-1 bg-[#f7f8fa] rounded-[10px]">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={type === tab.key}
                onClick={() => {
                  setType(tab.key);
                  setPage(1);
                  setData(null);
                  setIsLoading(true);
                }}
                className={cn(
                  'min-h-[34px] px-3 text-xs font-medium rounded-[6px] cursor-pointer',
                  type === tab.key ? 'bg-white text-[#182230] font-semibold shadow-sm' : 'text-[#5a6675]',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode, nama, telepon, email…"
            aria-label="Cari data master"
            className="min-h-[40px] w-64 max-w-full px-3 text-[13px] border border-[#cbd2dc] rounded-[10px] bg-white focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]"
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
            <span>Gagal memuat laporan master. Periksa koneksi internet dan coba lagi.</span>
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
        {isLoading && !data ? (
          [1, 2, 3, 4].map((i) => (
            <div key={i} className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white animate-pulse">
              <div className="h-3 w-20 bg-[#e2e6ec] rounded mb-3" />
              <div className="h-7 w-28 bg-[#e2e6ec] rounded" />
            </div>
          ))
        ) : (
          <>
            <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
              <span className="text-xs text-[#5a6675]">Jumlah produk</span>
              <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{data?.counts.products ?? 0}</p>
              <span className="text-xs text-[#5a6675]">Item aktif</span>
            </div>
            <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
              <span className="text-xs text-[#5a6675]">Jumlah supplier</span>
              <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{data?.counts.suppliers ?? 0}</p>
              <span className="text-xs text-[#5a6675]">Supplier aktif</span>
            </div>
            <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
              <span className="text-xs text-[#5a6675]">Jumlah pelanggan</span>
              <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{data?.counts.customers ?? 0}</p>
              <span className="text-xs text-[#5a6675]">Pelanggan aktif</span>
            </div>
            <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
              <span className="text-xs text-[#5a6675]">Nilai stok</span>
              <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{formatIDR(data?.summary.totalStockValue ?? 0)}</p>
              <span className="text-xs text-[#5a6675]">{data?.summary.totalStock ?? 0} unit aktif</span>
            </div>
          </>
        )}
      </section>

      {/* Master table */}
      <section aria-busy={isLoading} className="bg-white border border-[#e2e6ec] rounded-[14px]">
        <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
          <h2 className="m-0 text-[15px] font-semibold">
            {TABS.find((tab) => tab.key === type)?.label}
          </h2>
          <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#f7f8fa] text-[#5a6675]">
            {pagination.total} data
          </span>
        </div>

        {isLoading ? (
          <div className="p-4 grid gap-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 bg-[#f7f8fa] rounded-[8px] animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13px]">
              <caption className="sr-only">{`Laporan master ${TABS.find((tab) => tab.key === type)?.label ?? ''}`}</caption>
              <thead>
                <tr className="text-xs uppercase tracking-wider text-[#5a6675] bg-[#f7f8fa]">
                  {type === 'products' && (
                    <>
                      <th scope="col" className="text-left p-3">SKU</th>
                      <th scope="col" className="text-left p-3">Nama</th>
                      <th scope="col" className="text-left p-3">Jenis</th>
                      <th scope="col" className="text-left p-3">Kategori</th>
                      <th scope="col" className="text-left p-3">Merek</th>
                      <th scope="col" className="text-left p-3">Satuan</th>
                      <th scope="col" className="text-right p-3">Harga Jual</th>
                      <th scope="col" className="text-right p-3">Stok</th>
                      <th scope="col" className="text-right p-3">Nilai Stok</th>
                    </>
                  )}
                  {type === 'suppliers' && (
                    <>
                      <th scope="col" className="text-left p-3">Kode</th>
                      <th scope="col" className="text-left p-3">Nama</th>
                      <th scope="col" className="text-left p-3">Telepon</th>
                      <th scope="col" className="text-left p-3">Email</th>
                    </>
                  )}
                  {type === 'customers' && (
                    <>
                      <th scope="col" className="text-left p-3">Kode</th>
                      <th scope="col" className="text-left p-3">Nama</th>
                      <th scope="col" className="text-left p-3">Grup</th>
                      <th scope="col" className="text-right p-3">Diskon Grup (%)</th>
                      <th scope="col" className="text-left p-3">Telepon</th>
                      <th scope="col" className="text-left p-3">Email</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (type === 'products' ? emptyRow(9) : type === 'suppliers' ? emptyRow(4) : emptyRow(6))}
                {type === 'products' &&
                  (rows as ProductRow[]).map((row) => (
                    <tr key={row.id} className="border-b border-[#e2e6ec]">
                      <td className="p-3 font-mono text-xs">{row.sku}</td>
                      <td className="p-3 font-semibold">{row.name}</td>
                      <td className="p-3 text-[#5a6675]">{row.itemType}</td>
                      <td className="p-3 text-[#5a6675]">{row.categoryName ?? '—'}</td>
                      <td className="p-3 text-[#5a6675]">{row.brandName ?? '—'}</td>
                      <td className="p-3 text-[#5a6675]">{row.unitName ?? '—'}</td>
                      <td className="p-3 text-right tabular-nums">{formatIDR(row.basePrice)}</td>
                      <td className="p-3 text-right tabular-nums">{row.stockQty}</td>
                      <td className="p-3 text-right tabular-nums">{formatIDR(row.stockValue)}</td>
                    </tr>
                  ))}
                {type === 'suppliers' &&
                  (rows as SupplierRow[]).map((row) => (
                    <tr key={row.id} className="border-b border-[#e2e6ec]">
                      <td className="p-3 font-mono text-xs">{row.code}</td>
                      <td className="p-3 font-semibold">{row.name}</td>
                      <td className="p-3 text-[#5a6675]">{row.phone ?? '—'}</td>
                      <td className="p-3 text-[#5a6675]">{row.email ?? '—'}</td>
                    </tr>
                  ))}
                {type === 'customers' &&
                  (rows as CustomerRow[]).map((row) => (
                    <tr key={row.id} className="border-b border-[#e2e6ec]">
                      <td className="p-3 font-mono text-xs">{row.code}</td>
                      <td className="p-3 font-semibold">{row.name}</td>
                      <td className="p-3 text-[#5a6675]">{row.groupName}</td>
                      <td className="p-3 text-right tabular-nums">{row.groupDiscount}</td>
                      <td className="p-3 text-[#5a6675]">{row.phone ?? '—'}</td>
                      <td className="p-3 text-[#5a6675]">{row.email ?? '—'}</td>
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
            }}
          />
        )}
      </section>
    </div>
  );
}
