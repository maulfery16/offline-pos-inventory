'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Download, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

import {
  apiFetch, decodeSessionRole, getSessionInfo,
} from '@/core/auth/client';
import { formatIDR } from '@/shared/utils';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';
import { buildInventoryReportCsv } from '@/features/inventory/report';
import {
  fetchAllInventoryReportRows,
  type InventoryReportRow,
} from '@/features/inventory/inventoryReportRows';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';

interface ReportData {
  from: string;
  to: string;
  branchId: string | null;
  summary: {
    inQty: number;
    outQty: number;
    inValue: number;
    outValue: number;
    productCount: number;
    currentQty: number;
    currentValue: number;
  };
  rows: InventoryReportRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const todayInput = (): string => {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const monthStart = (): string => `${todayInput().slice(0, 8)}01`;

export default function InventoryReportPage() {
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const currentBranchId =
    getSessionInfo()?.branchId ?? '';
  const [scopeBranch, setScopeBranch] = useState(currentBranchId);
  useEffect(() => {
    const role = decodeSessionRole();
    if (role === 'admin' || role === 'owner') {
      setIsAdmin(true);
      setIsOwner(role === 'owner');
    } else {
      router.replace('/inventory');
    }
  }, [router]);

  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayInput);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [data, setData] = useState<ReportData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setPage(1);
  }, [from, to, scopeBranch]);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        from,
        to,
        page: String(page),
        limit: String(pageSize),
      });
      if (scopeBranch) params.set('branchId', scopeBranch);
      const res = await apiFetch(`/api/reports/inventory?${params.toString()}`);
      if (!res.ok) throw new Error('failed');
      setData((await res.json()) as ReportData);
    } catch {
      setData(null);
      setError('Laporan tidak bisa dimuat. Coba lagi.');
    } finally {
      setIsLoading(false);
    }
  }, [from, to, scopeBranch, page, pageSize]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  const exportCsv = async () => {
    if (!data || isExporting) return;
    setIsExporting(true);
    try {
      const allRows = await fetchAllInventoryReportRows({
        from: data.from,
        to: data.to,
        branchId: data.branchId,
      });
      const csv = buildInventoryReportCsv(allRows, { from: data.from, to: data.to });
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `laporan-persediaan-${data.from}-${data.to}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengekspor laporan persediaan');
    } finally {
      setIsExporting(false);
    }
  };

  if (!isAdmin) return null;

  return (
    <div className="grid gap-6 min-w-0 [&>*]:min-w-0">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/inventory"
            className="inline-flex items-center gap-1 rounded-[6px] text-xs font-medium text-[#5a6675] hover:text-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Inventaris
          </Link>
          <h2 className="m-0 mt-2 text-[15px] font-semibold text-[#182230]">Laporan persediaan</h2>
          <p className="m-0 mt-1 text-[13px] text-[#5a6675]">
            Rekap mutasi per produk: saldo awal, masuk, keluar, dan saldo akhir menurut tanggal dokumen.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void exportCsv()}
            disabled={!data || data.pagination.total === 0 || isExporting}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-[10px] border border-[#cbd2dc] bg-white px-3 text-[13px] font-medium text-[#475569] hover:border-[#0f6d5f] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
          >
            {isExporting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4" aria-hidden="true" />
            )}
            {isExporting ? 'Mengekspor…' : 'Ekspor CSV'}
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={isLoading}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-[10px] border border-[#cbd2dc] bg-white px-3 text-[13px] font-medium text-[#475569] hover:border-[#0f6d5f] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
          >
            {isLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
            Muat ulang
          </button>
        </div>
      </section>

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white p-4 lg:p-5">
        <div className="flex flex-wrap items-end gap-3">
          {isOwner && (
            <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
              Cabang
              <AsyncSearchableSelect<{ id: string; name: string; code: string }>
                endpoint="/api/branches"
                value={scopeBranch || 'all'}
                onValueChange={(value) => setScopeBranch(value)}
                leadingOptions={[{ value: 'all', label: 'Semua cabang' }]}
                mapOption={(branch) => ({
                  value: branch.id,
                  label: `${branch.name} · ${branch.code}`,
                })}
                placeholder="Semua cabang"
                searchPlaceholder="Cari cabang…"
                emptyMessage="Cabang tidak ditemukan."
                ariaLabel="Pilih cabang laporan"
                className="min-h-[40px] w-[220px] text-[13px]"
              />
            </label>
          )}
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Dari tanggal
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Sampai tanggal
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => void load()}
            disabled={isLoading || !from || !to}
            className="inline-flex min-h-[40px] items-center rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
          >
            Tampilkan
          </button>
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-[14px] border border-[#e8b4ae] bg-[#fbe8e5] px-4 py-3 text-[13px] text-[#a52b22]">
          {error}
        </p>
      ) : isLoading && !data ? (
        <section className="flex items-center gap-2 rounded-[14px] border border-[#e2e6ec] bg-white p-8 text-[13px] text-[#5a6675]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat laporan…
        </section>
      ) : data ? (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-4">
              <span className="text-xs text-[#5a6675]">Masuk ({data.from} – {data.to})</span>
              <p className="m-0 mt-1 text-xl font-bold tabular-nums text-[#136b3f]">{data.summary.inQty > 0 ? `+${data.summary.inQty}` : '0'}</p>
              <span className="text-xs tabular-nums text-[#5a6675]">{formatIDR(data.summary.inValue)}</span>
            </div>
            <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-4">
              <span className="text-xs text-[#5a6675]">Keluar</span>
              <p className="m-0 mt-1 text-xl font-bold tabular-nums text-[#a52b22]">{data.summary.outQty > 0 ? `−${data.summary.outQty}` : '0'}</p>
              <span className="text-xs tabular-nums text-[#5a6675]">{formatIDR(data.summary.outValue)}</span>
            </div>
            <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-4">
              <span className="text-xs text-[#5a6675]">Stok saat ini</span>
              <p className="m-0 mt-1 text-xl font-bold tabular-nums text-[#182230]">{data.summary.currentQty}</p>
              <span className="text-xs tabular-nums text-[#5a6675]">{data.summary.productCount} produk bergerak</span>
            </div>
            <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-4">
              <span className="text-xs text-[#5a6675]">Nilai persediaan (HPP)</span>
              <p className="m-0 mt-1 text-xl font-bold tabular-nums text-[#182230]">{formatIDR(data.summary.currentValue)}</p>
              <span className="text-xs text-[#5a6675]">Semua batch aktif</span>
            </div>
          </section>

          <section className="rounded-[14px] border border-[#e2e6ec] bg-white">
            <div className="border-b border-[#e2e6ec] p-4 lg:p-5">
              <h2 className="m-0 text-[15px] font-semibold">Rekap per produk</h2>
              <p className="m-0 mt-1 text-xs text-[#5a6675]">
                Klik nama produk untuk membuka kartu stok.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[840px]">
                <thead>
                  <tr className="bg-[#f7f8fa] text-xs uppercase tracking-wider text-[#5a6675]">
                    <th scope="col" className="p-4 text-left lg:px-5">Produk</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Awal</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Masuk</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Keluar</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Akhir</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Nilai masuk</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Nilai keluar</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-left text-sm text-[#5a6675] sm:text-center">
                        Tidak ada mutasi pada rentang ini.
                      </td>
                    </tr>
                  ) : (
                    data.rows.map((row) => (
                      <tr key={row.productId} className="border-b border-[#e2e6ec] last:border-b-0">
                        <td className="p-4 lg:px-5">
                          <Link
                            href={`/inventory/stock-card?product=${encodeURIComponent(row.productId)}`}
                            className="text-[13px] font-semibold text-[#0f6d5f] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] rounded-[4px]"
                          >
                            {row.productName}
                          </Link>
                          <p className="m-0 mt-0.5 text-xs text-[#5a6675]">{row.sku}</p>
                        </td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#5a6675] lg:px-5">{row.openingQty}</td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#136b3f] lg:px-5">{row.inQty > 0 ? `+${row.inQty}` : '0'}</td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#a52b22] lg:px-5">{row.outQty > 0 ? `−${row.outQty}` : '0'}</td>
                        <td className="p-4 text-right text-[13px] font-semibold tabular-nums text-[#182230] lg:px-5">{row.closingQty}</td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#5a6675] lg:px-5">{formatIDR(row.inValue)}</td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#5a6675] lg:px-5">{formatIDR(row.outValue)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={data.pagination.page}
              pageSize={pageSize}
              total={data.pagination.total}
              totalPages={data.pagination.totalPages}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </section>
        </>
      ) : null}
    </div>
  );
}
