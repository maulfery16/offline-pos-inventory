'use client';

import { useEffect, useState } from 'react';
import { Download, Info, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { cn, formatIDR } from '@/shared/utils';
import { apiFetch, getSessionInfo } from '@/core/auth/client';
import { useRequireAuth } from '@/core/auth/useRequireAuth';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize, PaginationMeta } from '@/shared/utils/pagination';
import { applyDateChange, defaultReportRange } from '@/features/reports/reportRange';
import { buildPurchaseCsv } from '@/features/reports/purchaseCsv';

interface SupplierRow {
  supplierId: string;
  supplierName: string;
  invoiceCount: number;
  totalQty: number;
  totalCogs: number;
}

interface ItemRow {
  productId: string;
  sku: string;
  productName: string;
  qty: number;
  totalCogs: number;
}

interface ReturnRow {
  id: string;
  documentNumber: string;
  supplierName: string;
  creditDate: string;
  totalCost: number;
}

interface PurchaseReport {
  from: string;
  to: string;
  branchId: string | null;
  summary: {
    invoiceCount: number;
    totalQty: number;
    totalCogs: number;
    returnCount: number;
    totalReturns: number;
  };
  perSupplier: SupplierRow[];
  perItem: ItemRow[];
  returns: ReturnRow[];
  pagination?: {
    suppliers: PaginationMeta;
    items: PaginationMeta;
    returns: PaginationMeta;
  };
}

function formatDateWib(iso: string): string {
  return new Date(iso).toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function PurchaseReportPage() {
  useRequireAuth(['owner']);
  const sessionInfo = getSessionInfo();
  const [initialRange] = useState(() => defaultReportRange());
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [branchScope, setBranchScope] = useState<'current' | 'all'>('current');
  const [data, setData] = useState<PurchaseReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [tick, setTick] = useState(0);

  const [supplierPageSize, setSupplierPageSize] = useState<PageSize>(10);
  const [itemPageSize, setItemPageSize] = useState<PageSize>(10);
  const [returnPageSize, setReturnPageSize] = useState<PageSize>(10);
  const [supplierPage, setSupplierPage] = useState(1);
  const [itemPage, setItemPage] = useState(1);
  const [returnPage, setReturnPage] = useState(1);

  useEffect(() => {
    setSupplierPage(1);
    setItemPage(1);
    setReturnPage(1);
    setData(null);
  }, [from, to, branchScope]);

  useEffect(() => {
    if (sessionInfo?.role !== 'owner' || !from || !to) return;
    const controller = new AbortController();
    setIsLoading(true);
    setIsError(false);
    const qs = new URLSearchParams({
      from,
      to,
      supplierPage: String(supplierPage),
      supplierLimit: String(supplierPageSize),
      itemPage: String(itemPage),
      itemLimit: String(itemPageSize),
      returnPage: String(returnPage),
      returnLimit: String(returnPageSize),
    });
    if (branchScope === 'all') qs.set('branchId', 'all');
    apiFetch(`/api/reports/purchase?${qs.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('Non-OK response');
        return res.json() as Promise<PurchaseReport>;
      })
      .then((json) => setData(json))
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setData(null);
        setIsError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    from,
    to,
    branchScope,
    supplierPage,
    supplierPageSize,
    itemPage,
    itemPageSize,
    returnPage,
    returnPageSize,
    tick,
  ]);

  if (sessionInfo?.role !== 'owner') return null;

  const summary = data?.summary;
  const perSupplier = data?.perSupplier ?? [];
  const perItem = data?.perItem ?? [];
  const returns = data?.returns ?? [];
  const supplierMeta = data?.pagination?.suppliers ?? {
    page: supplierPage,
    limit: supplierPageSize,
    total: 0,
    totalPages: 1,
  };
  const itemMeta = data?.pagination?.items ?? {
    page: itemPage,
    limit: itemPageSize,
    total: 0,
    totalPages: 1,
  };
  const returnMeta = data?.pagination?.returns ?? {
    page: returnPage,
    limit: returnPageSize,
    total: 0,
    totalPages: 1,
  };

  const exportCsv = async () => {
    if (!data || isError || isExporting) return;
    setIsExporting(true);
    try {
      const allItems: ItemRow[] = [];
      let pageNo = 1;
      let totalPages = 1;
      do {
        const qs = new URLSearchParams({
          from: data.from,
          to: data.to,
          itemPage: String(pageNo),
          itemLimit: '100',
        });
        if (data.branchId === null) qs.set('branchId', 'all');
        const res = await apiFetch(`/api/reports/purchase?${qs.toString()}`);
        if (!res.ok) throw new Error('export failed');
        const chunk = (await res.json()) as PurchaseReport;
        allItems.push(...chunk.perItem);
        totalPages = chunk.pagination?.items.totalPages ?? 1;
        pageNo += 1;
      } while (pageNo <= totalPages);
      const csv = buildPurchaseCsv({
        from: data.from,
        to: data.to,
        summary: data.summary,
        perItem: allItems,
      });
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `laporan-pembelian-${data.from}-${data.to}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Gagal mengekspor CSV. Coba lagi.');
    } finally {
      setIsExporting(false);
    }
  };

  const tableSection = (
    title: string,
    countLabel: string,
    rows: React.ReactNode,
    cols: React.ReactNode,
    footer?: React.ReactNode,
  ) => (
    <section aria-busy={isLoading} className="bg-white border border-[#e2e6ec] rounded-[14px]">
      <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
        <h2 className="m-0 text-[15px] font-semibold">{title}</h2>
        <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#f7f8fa] text-[#5a6675]">
          {countLabel}
        </span>
      </div>
      {isLoading ? (
        <div className="p-4 grid gap-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-10 bg-[#f7f8fa] rounded-[8px] animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-[13px]">
            <thead>
              <tr className="text-xs uppercase tracking-wider text-[#5a6675] bg-[#f7f8fa]">{cols}</tr>
            </thead>
            <tbody>{rows}</tbody>
          </table>
        </div>
      )}
      {!isLoading && footer}
    </section>
  );

  const emptyRow = (text: string, span: number) => (
    <tr>
      <td colSpan={span} className="p-8 text-center text-[13px] text-[#5a6675]">
        {text}
      </td>
    </tr>
  );

  return (
    <div className="grid gap-6">
      {/* Actions: branch scope, date range, CSV */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 p-1 bg-[#f7f8fa] rounded-[10px]">
            <button
              type="button"
              onClick={() => setBranchScope('current')}
              aria-pressed={branchScope === 'current'}
              className={cn('min-h-[34px] px-3 text-xs font-medium rounded-[6px] cursor-pointer', branchScope === 'current' ? 'bg-white text-[#182230] font-semibold shadow-sm' : 'text-[#5a6675]')}
            >
              Cabang ini
            </button>
            <button
              type="button"
              onClick={() => setBranchScope('all')}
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
              }}
              className="min-h-[40px] px-3 text-[13px] border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]"
            />
          </label>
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
            <span>Gagal memuat laporan pembelian. Periksa koneksi internet dan coba lagi.</span>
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
          ? [1, 2, 3, 4].map((i) => (
              <div key={i} className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white animate-pulse">
                <div className="h-3 w-20 bg-[#e2e6ec] rounded mb-3" />
                <div className="h-7 w-28 bg-[#e2e6ec] rounded" />
              </div>
            ))
          : [
              { label: 'Total pembelian', value: formatIDR(summary?.totalCogs ?? 0), sub: 'Nilai HPP pembelian' },
              { label: 'Jumlah faktur', value: String(summary?.invoiceCount ?? 0), sub: 'Faktur barang masuk' },
              { label: 'Total qty', value: String(summary?.totalQty ?? 0), sub: 'Unit diterima' },
              {
                label: 'Retur pembelian',
                value: formatIDR(summary?.totalReturns ?? 0),
                sub: `${summary?.returnCount ?? 0} retur`,
              },
            ].map((card) => (
              <div key={card.label} className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
                <span className="text-xs text-[#5a6675]">{card.label}</span>
                <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{card.value}</p>
                <span className="text-xs text-[#5a6675]">{card.sub}</span>
              </div>
            ))}
      </section>

      {/* Per supplier */}
      {tableSection(
        'Pembelian per supplier',
        `${supplierMeta.total} supplier`,
        perSupplier.length === 0
          ? emptyRow('Belum ada pembelian pada periode ini.', 4)
          : perSupplier.map((row) => (
              <tr key={row.supplierId} className="border-b border-[#e2e6ec]">
                <td className="p-3 font-semibold">{row.supplierName}</td>
                <td className="p-3 text-right tabular-nums">{row.invoiceCount}</td>
                <td className="p-3 text-right tabular-nums">{row.totalQty}</td>
                <td className="p-3 text-right tabular-nums">{formatIDR(row.totalCogs)}</td>
              </tr>
            )),
        <>
          <th scope="col" className="text-left p-3">Supplier</th>
          <th scope="col" className="text-right p-3">Faktur</th>
          <th scope="col" className="text-right p-3">Qty</th>
          <th scope="col" className="text-right p-3">Total HPP</th>
        </>,
        supplierMeta.total > 0 && (
          <TablePagination
            page={supplierPage}
            pageSize={supplierPageSize}
            total={supplierMeta.total}
            totalPages={supplierMeta.totalPages}
            onPageChange={setSupplierPage}
            onPageSizeChange={(size) => {
              setSupplierPageSize(size);
              setSupplierPage(1);
            }}
          />
        ),
      )}

      {/* Per item */}
      {tableSection(
        'Pembelian per item',
        `${itemMeta.total} item`,
        perItem.length === 0
          ? emptyRow('Belum ada item pembelian pada periode ini.', 3)
          : perItem.map((row) => (
              <tr key={row.productId} className="border-b border-[#e2e6ec]">
                <td className="p-3">
                  <span className="font-semibold">{row.productName}</span>
                  <span className="block text-xs text-[#5a6675] font-mono">{row.sku}</span>
                </td>
                <td className="p-3 text-right tabular-nums">{row.qty}</td>
                <td className="p-3 text-right tabular-nums">{formatIDR(row.totalCogs)}</td>
              </tr>
            )),
        <>
          <th scope="col" className="text-left p-3">Produk</th>
          <th scope="col" className="text-right p-3">Qty</th>
          <th scope="col" className="text-right p-3">Total HPP</th>
        </>,
        itemMeta.total > 0 && (
          <TablePagination
            page={itemPage}
            pageSize={itemPageSize}
            total={itemMeta.total}
            totalPages={itemMeta.totalPages}
            onPageChange={setItemPage}
            onPageSizeChange={(size) => {
              setItemPageSize(size);
              setItemPage(1);
            }}
          />
        ),
      )}

      {/* Returns */}
      {tableSection(
        'Retur pembelian',
        `${returnMeta.total} retur`,
        returns.length === 0
          ? emptyRow('Belum ada retur pembelian pada periode ini.', 4)
          : returns.map((row) => (
              <tr key={row.id} className="border-b border-[#e2e6ec]">
                <td className="p-3 whitespace-nowrap tabular-nums">{formatDateWib(row.creditDate)}</td>
                <td className="p-3 font-mono text-xs">{row.documentNumber}</td>
                <td className="p-3 text-[#5a6675]">{row.supplierName}</td>
                <td className="p-3 text-right tabular-nums">{formatIDR(row.totalCost)}</td>
              </tr>
            )),
        <>
          <th scope="col" className="text-left p-3">Tanggal</th>
          <th scope="col" className="text-left p-3">No. Dokumen</th>
          <th scope="col" className="text-left p-3">Supplier</th>
          <th scope="col" className="text-right p-3">Nilai</th>
        </>,
        returnMeta.total > 0 && (
          <TablePagination
            page={returnPage}
            pageSize={returnPageSize}
            total={returnMeta.total}
            totalPages={returnMeta.totalPages}
            onPageChange={setReturnPage}
            onPageSizeChange={(size) => {
              setReturnPageSize(size);
              setReturnPage(1);
            }}
          />
        ),
      )}
    </div>
  );
}
