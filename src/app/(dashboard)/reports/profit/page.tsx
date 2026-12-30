'use client';

import { useState, useEffect, useRef, startTransition } from 'react';
import { Info, RefreshCw, Clock, CheckCircle2, AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/shared/utils';
import { apiFetch, getSessionInfo } from '@/core/auth/client';
import { useRequireAuth } from '@/core/auth/useRequireAuth';
import { formatIDR } from '@/shared/utils';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize, PaginationMeta } from '@/shared/utils/pagination';
import { applyDateChange, defaultReportRange } from '@/features/reports/reportRange';
import {
  buildProfitSheetHtml,
  fetchAllProfitProducts,
  fetchAllProfitShifts,
} from '@/features/reports/profitPrint';
import { buildProfitExport, isProfitExportCurrent } from '@/features/reports/profitExport';
import { ExportMenu } from '@/shared/components/ExportMenu';
import type { ExportFormat } from '@/shared/export/browser';
import { useExportDocument } from '@/shared/export/useExportDocument';

interface ReportItem {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
}

interface ReportData {
  totalRevenue: number;
  totalRounding?: number;
  dailyBucket?: 'day' | 'month';
  totalCOGS: number;
  grossProfit: number;
  grossMarginPct: string;
  transactionCount: number;
  paymentBreakdown: { cash: number; qris: number; card: number };
  items: ReportItem[];
  pagination?: PaginationMeta;
  daily?: Array<{ date: string; revenue: number; grossProfit: number; transactionCount: number }>;
  branchBreakdown?: Array<{
    branchId: string;
    branchName: string;
    transactionCount: number;
    totalRevenue: number;
    grossProfit: number;
  }>;
  cashierBreakdown?: Array<{
    cashierId: string | null;
    cashierName: string;
    transactionCount: number;
    totalRevenue: number;
  }>;
  customerBreakdown?: Array<{
    customerId: string | null;
    customerName: string;
    transactionCount: number;
    totalRevenue: number;
  }>;
}

interface ShiftReport {
  id: string;
  closedAt: string;
  expectedCash: number;
  physicalCash: number;
  variance: number;
  status: 'ok' | 'review';
  note: string | null;
  openingCash?: number;
  cashIn?: number;
  cashOut?: number;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolutionNote?: string | null;
  transactionCount: number;
  totalRevenue: number;
}



function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function ProfitReportPage() {
  useRequireAuth(['owner']);
  const sessionInfo = getSessionInfo();
  const [initialRange] = useState(() => defaultReportRange());
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [branchScope, setBranchScope] = useState<'current' | 'all'>('current');
  const [resolveNote, setResolveNote] = useState('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const [reportData, setReportData] = useState<ReportData | null>(null);
  const [isLoadingReport, setIsLoadingReport] = useState(false);
  const [isErrorReport, setIsErrorReport] = useState(false);
  const [shiftHistory, setShiftHistory] = useState<ShiftReport[]>([]);
  const [isLoadingShifts, setIsLoadingShifts] = useState(false);
  const [expandedShiftId, setExpandedShiftId] = useState<string | null>(null);
  const [shiftPage, setShiftPage] = useState(1);
  const [shiftPageSize, setShiftPageSize] = useState<PageSize>(10);
  const [shiftPagination, setShiftPagination] = useState({ total: 0, totalPages: 1 });
  const [productPage, setProductPage] = useState(1);
  const [productPageSize, setProductPageSize] = useState<PageSize>(10);
  const [isPrinting, setIsPrinting] = useState(false);
  const { exporting, run } = useExportDocument();
  const loadedKeyRef = useRef<string | null>(null);
  const filterKey = `${from}|${to}|${branchScope}`;
  const filterKeyRef = useRef(filterKey);

  useEffect(() => {
    filterKeyRef.current = filterKey;
  }, [filterKey]);

  const fetchShiftHistory = () => {
    if (sessionInfo?.role !== 'owner') return;
    setIsLoadingShifts(true);
    const qs = new URLSearchParams({
      page: String(shiftPage),
      limit: String(shiftPageSize),
    });
    if (sessionInfo?.role === 'owner' && branchScope === 'all') qs.set('branchId', 'all');
    apiFetch(`/api/reports/shift?${qs.toString()}`)
      .then((r) => r.ok ? r.json() : null)
      .then((data) => {
        if (data?.data) {
          setShiftHistory(data.data);
          setShiftPagination({
            total: data.pagination?.total ?? data.data.length,
            totalPages: data.pagination?.totalPages ?? 1,
          });
        }
      })
      .catch(() => {})
      .finally(() => setIsLoadingShifts(false));
  };

  const fetchReport = () => {
    if (sessionInfo?.role !== 'owner') return;
    if (!from || !to) return;
    setIsLoadingReport(true);
    setIsErrorReport(false);
    const requestKey = `${from}|${to}|${branchScope}`;
    const qs = new URLSearchParams({
      from,
      to,
      page: String(productPage),
      limit: String(productPageSize),
    });
    if (sessionInfo?.role === 'owner' && branchScope === 'all') qs.set('branchId', 'all');
    apiFetch(`/api/reports/profit?${qs.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error('Non-OK response');
        return res.json();
      })
      .then((json: ReportData) => {
        setReportData(json);
        loadedKeyRef.current = requestKey;
      })
      .catch(() => {
        loadedKeyRef.current = null;
        setIsErrorReport(true);
      })
      .finally(() => setIsLoadingReport(false));
  };

  useEffect(() => {
    startTransition(() => fetchReport());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, branchScope, productPage, productPageSize]);

  useEffect(() => {
    startTransition(() => fetchShiftHistory());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchScope, shiftPage, shiftPageSize]);

  // Derived values from API response
  const totalRevenue = reportData?.totalRevenue ?? 0;
  const totalRounding = reportData?.totalRounding ?? 0;
  const totalCOGS = reportData?.totalCOGS ?? 0;
  const grossProfit = reportData?.grossProfit ?? 0;
  const marginPct = reportData ? parseFloat(reportData.grossMarginPct) : 0;
  const trxCount = reportData?.transactionCount ?? 0;
  const products = reportData?.items ?? [];
  const productPagination = reportData?.pagination ?? {
    page: productPage,
    limit: productPageSize,
    total: 0,
    totalPages: 1,
  };
  const basket = trxCount > 0 ? totalRevenue / trxCount : 0;

  const exportReport = (format: ExportFormat) => {
    if (format === 'print') return printReport();
    const snapshot = reportData;
    const exportFrom = from;
    const exportTo = to;
    const exportBranchScope = branchScope;
    const exportKey = `${exportFrom}|${exportTo}|${exportBranchScope}`;
    if (
      !snapshot ||
      !exportFrom ||
      !exportTo ||
      !isProfitExportCurrent({
        loadedKey: loadedKeyRef.current,
        currentKey: exportKey,
        isLoading: isLoadingReport,
        isError: isErrorReport,
        hasData: true,
      })
    ) {
      return Promise.resolve();
    }
    return run(format, async () => {
      const allItems = await fetchAllProfitProducts({
        from: exportFrom,
        to: exportTo,
        allBranches: exportBranchScope === 'all',
      });
      if (filterKeyRef.current !== exportKey || loadedKeyRef.current !== exportKey) {
        return null;
      }
      return buildProfitExport({
        from: exportFrom,
        to: exportTo,
        totalRevenue: snapshot.totalRevenue,
        totalRounding: snapshot.totalRounding ?? 0,
        totalCOGS: snapshot.totalCOGS,
        grossProfit: snapshot.grossProfit,
        grossMarginPct: snapshot.grossMarginPct,
        transactionCount: snapshot.transactionCount,
        items: allItems,
      });
    });
  };

  const printReport = async () => {
    const snapshot = reportData;
    const exportFrom = from;
    const exportTo = to;
    const exportBranchScope = branchScope;
    const exportKey = `${exportFrom}|${exportTo}|${exportBranchScope}`;
    if (
      !snapshot ||
      !exportFrom ||
      !exportTo ||
      isPrinting ||
      !isProfitExportCurrent({
        loadedKey: loadedKeyRef.current,
        currentKey: exportKey,
        isLoading: isLoadingReport,
        isError: isErrorReport,
        hasData: true,
      })
    ) {
      return;
    }
    setIsPrinting(true);
    // Open before fetching so the browser treats the new tab as part of the click gesture.
    const win = window.open('', '_blank', 'width=1100,height=800');
    if (!win) {
      toast.error('Popup diblokir. Izinkan popup untuk mencetak laporan.');
      setIsPrinting(false);
      return;
    }
    try {
      const [allProducts, allShifts] = await Promise.all([
        fetchAllProfitProducts({
          from: exportFrom,
          to: exportTo,
          allBranches: exportBranchScope === 'all',
        }),
        fetchAllProfitShifts({ allBranches: exportBranchScope === 'all' }),
      ]);
      if (filterKeyRef.current !== exportKey || loadedKeyRef.current !== exportKey) {
        win.close();
        return;
      }
      const html = buildProfitSheetHtml({
        from: exportFrom,
        to: exportTo,
        scopeLabel: exportBranchScope === 'all' ? 'Semua cabang' : 'Cabang ini',
        totalRevenue: snapshot.totalRevenue,
        totalRounding: snapshot.totalRounding ?? 0,
        totalCOGS: snapshot.totalCOGS,
        grossProfit: snapshot.grossProfit,
        grossMarginPct: snapshot.grossMarginPct,
        transactionCount: snapshot.transactionCount,
        products: allProducts,
        shifts: allShifts,
      });
      win.document.write(html);
      win.document.close();
      win.focus();
      win.print();
    } catch (error) {
      win.close();
      toast.error(error instanceof Error ? error.message : 'Gagal menyiapkan laporan cetak');
    } finally {
      setIsPrinting(false);
    }
  };

  const handleResolveShift = async (id: string) => {
    setResolvingId(id);
    try {
      const res = await apiFetch(`/api/reports/shift/${id}/resolve`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: resolveNote }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Gagal menyelesaikan selisih shift');
      toast.success('Selisih shift ditandai selesai ditinjau.');
      setResolveNote('');
      fetchShiftHistory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyelesaikan selisih shift');
    } finally {
      setResolvingId(null);
    }
  };

  if (sessionInfo?.role !== 'owner') return null;

  return (
    <div className="grid gap-6">
      {/* Period actions: owner branch scope, date range, CSV export, print */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {sessionInfo?.role === 'owner' && (
            <div className="flex gap-1 p-1 bg-[#f7f8fa] rounded-[10px]">
              <button
                type="button"
                onClick={() => { setBranchScope('current'); setShiftPage(1); setProductPage(1); }}
                aria-pressed={branchScope === 'current'}
                className={cn('min-h-[34px] px-3 text-xs font-medium rounded-[6px] cursor-pointer', branchScope === 'current' ? 'bg-white text-[#182230] font-semibold shadow-sm' : 'text-[#5a6675]')}
              >
                Cabang ini
              </button>
              <button
                type="button"
                onClick={() => { setBranchScope('all'); setShiftPage(1); setProductPage(1); }}
                aria-pressed={branchScope === 'all'}
                className={cn('min-h-[34px] px-3 text-xs font-medium rounded-[6px] cursor-pointer', branchScope === 'all' ? 'bg-white text-[#182230] font-semibold shadow-sm' : 'text-[#5a6675]')}
              >
                Semua cabang
              </button>
            </div>
          )}
          <label className="flex items-center gap-2 text-[13px] text-[#5a6675]">
            Dari
            <input
              type="date"
              required
              value={from}
              onChange={(e) => { const next = applyDateChange({ from, to }, 'from', e.target.value); if (!next) return; setFrom(next.from); setTo(next.to); setProductPage(1); }}
              className="min-h-[40px] px-3 text-[13px] border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]"
            />
          </label>
          <label className="flex items-center gap-2 text-[13px] text-[#5a6675]">
            Sampai
            <input
              type="date"
              required
              value={to}
              onChange={(e) => { const next = applyDateChange({ from, to }, 'to', e.target.value); if (!next) return; setFrom(next.from); setTo(next.to); setProductPage(1); }}
              className="min-h-[40px] px-3 text-[13px] border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]"
            />
          </label>
        </div>
        <div className="flex items-center gap-2">
          <ExportMenu
            onExport={exportReport}
            disabled={!reportData || isLoadingReport || isErrorReport}
            busy={exporting !== null || isPrinting}
          />
        </div>
      </div>

      {/* Error state */}
      {isErrorReport && !isLoadingReport && (
        <div className="flex items-center justify-between gap-3 p-4 rounded-[10px] bg-[#fdf0da] text-[#8a5300] text-[13px]">
          <div className="flex gap-2">
            <Info className="w-4 h-4 flex-none mt-0.5" />
            <span>Gagal memuat data laporan. Periksa koneksi internet dan coba lagi.</span>
          </div>
          <button
            type="button"
            onClick={fetchReport}
            className="flex items-center gap-1.5 min-h-[34px] px-3 text-[13px] font-medium bg-white border border-[#e2c07a] rounded-[8px] hover:bg-[#fdf8ee] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Coba lagi
          </button>
        </div>
      )}

      {/* KPI skeleton */}
      {isLoadingReport && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white animate-pulse">
              <div className="h-3 w-24 bg-[#e2e6ec] rounded mb-3" />
              <div className="h-7 w-32 bg-[#e2e6ec] rounded" />
            </div>
          ))}
        </div>
      )}

      {/* KPIs */}
      {!isLoadingReport && (
        <section className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
          <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
            <span className="text-xs text-[#5a6675]">Penjualan bersih</span>
            <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{formatIDR(totalRevenue)}</p>
            <span className="text-xs text-[#5a6675]">Rata-rata {formatIDR(basket)} per transaksi</span>
          </div>
          <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
            <span className="text-xs text-[#5a6675]">HPP aktual (FEFO)</span>
            <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{formatIDR(totalCOGS)}</p>
            <span className="text-xs text-[#5a6675]">Dari batch yang benar-benar terjual</span>
          </div>
          <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
            <span className="text-xs text-[#5a6675]">Laba kotor</span>
            <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{formatIDR(grossProfit)}</p>
            <span className={cn('text-xs font-medium', marginPct >= 22 ? 'text-[#136b3f]' : 'text-[#a52b22]')}>
              {marginPct >= 22 ? 'Di atas target 22% · komposisi produk sehat' : 'Di bawah target 22% · periksa margin produk cepat laku'}
            </span>
          </div>
          <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
            <span className="text-xs text-[#5a6675]">Margin laba kotor</span>
            <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{marginPct.toFixed(1).replace('.', ',')}%</p>
            <span className="text-xs text-[#5a6675]">Target cabang 22%</span>
          </div>
          <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
            <span className="text-xs text-[#5a6675]">Rata-rata nilai transaksi</span>
            <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{formatIDR(basket)}</p>
            <span className="text-xs text-[#5a6675]">{trxCount} transaksi · {from} – {to}</span>
          </div>
        </section>
      )}

      {/* Charts row */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.5fr_1fr] gap-6 items-start">
        {/* Trend chart — period selector + info placeholder */}
        <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
          <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
            <h2 className="m-0 text-[15px] font-semibold">Tren penjualan vs laba kotor</h2>
            <div className="flex flex-wrap gap-4 text-xs text-[#5a6675]">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-[#12507f]" />Penjualan</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-[#0f6d5f]" />Laba kotor</span>
            </div>
          </div>
          <div className="p-4 lg:p-5">
            {/* Chart skeleton */}
            {isLoadingReport && (
              <div className="w-full h-[120px] bg-[#f7f8fa] rounded-[10px] animate-pulse" />
            )}

            {/* Trend bars */}
            {!isLoadingReport && (() => {
              const daily = reportData?.daily ?? [];
              if (daily.length === 0) {
                return (
                  <div className="flex flex-col items-center justify-center gap-2 w-full h-[140px] rounded-[10px] bg-[#f7f8fa]">
                    <Info className="w-4 h-4 text-[#5a6675]" />
                    <p className="text-[13px] text-[#5a6675] m-0">Belum ada transaksi pada periode ini.</p>
                  </div>
                );
              }
              const maxValue = Math.max(1, ...daily.map((d) => Math.max(d.revenue, d.grossProfit)));
              return (
                <div className="grid gap-2">
                  <div className="flex items-end gap-1.5 h-[150px] w-full overflow-x-auto pb-1">
                    {daily.map((day) => (
                      <div key={day.date} className="flex-1 min-w-[14px] flex flex-col justify-end items-center gap-1 group" title={`${day.date}: penjualan ${formatIDR(day.revenue)}, laba ${formatIDR(day.grossProfit)}, ${day.transactionCount} trx`}>
                        <div className="flex items-end gap-[2px] w-full h-[120px]">
                          <span className="flex-1 rounded-t bg-[#12507f]/70" style={{ height: `${Math.max(2, (Math.max(0, day.revenue) / maxValue) * 100)}%` }} />
                          <span className="flex-1 rounded-t bg-[#0f6d5f]/80" style={{ height: `${Math.max(2, (Math.max(0, day.grossProfit) / maxValue) * 100)}%` }} />
                        </div>
                        <span className="text-[9px] text-[#8a94a3] whitespace-nowrap">{day.date.slice(5)}</span>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-[#5a6675] m-0">
                    Total {formatIDR(totalRevenue)} penjualan · {formatIDR(grossProfit)} laba kotor · {from} – {to}
                    {reportData?.dailyBucket === 'month' ? ' · tren bulanan' : ''}
                  </p>
                </div>
              );
            })()}
          </div>
        </section>

        {/* Branch breakdown — simplified, single-branch total */}
        <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
          <div className="p-4 lg:p-5 border-b border-[#e2e6ec]">
            <h2 className="m-0 text-[15px] font-semibold">Ringkasan periode</h2>
          </div>
          <div className="p-4 lg:p-5">
            {isLoadingReport && (
              <div className="grid gap-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 bg-[#f7f8fa] rounded-[8px] animate-pulse" />
                ))}
              </div>
            )}
            {!isLoadingReport && (
              <div className="grid gap-3 text-[13px]">
                <div className="flex items-baseline justify-between p-3 rounded-[10px] bg-[#f7f8fa]">
                  <span className="text-[#5a6675]">Total penjualan</span>
                  <strong className="tabular-nums">{formatIDR(totalRevenue)}</strong>
                </div>
                {totalRounding !== 0 && (
                  <div className="flex items-baseline justify-between p-3 rounded-[10px] bg-[#f7f8fa]">
                    <span className="text-[#5a6675]">Pembulatan</span>
                    <strong className="tabular-nums">
                      {totalRounding > 0 ? '+' : '−'}{formatIDR(Math.abs(totalRounding))}
                    </strong>
                  </div>
                )}
                <div className="flex items-baseline justify-between p-3 rounded-[10px] bg-[#f7f8fa]">
                  <span className="text-[#5a6675]">HPP aktual</span>
                  <strong className="tabular-nums">{formatIDR(totalCOGS)}</strong>
                </div>
                <div className="flex items-baseline justify-between p-3 rounded-[10px] bg-[#f7f8fa]">
                  <span className="text-[#5a6675]">Laba kotor</span>
                  <strong className="tabular-nums text-[#136b3f]">{formatIDR(grossProfit)}</strong>
                </div>
                <div className="flex items-baseline justify-between p-3 rounded-[10px] bg-[#f7f8fa]">
                  <span className="text-[#5a6675]">Jumlah transaksi</span>
                  <strong className="tabular-nums">{trxCount}</strong>
                </div>
                {totalRevenue > 0 && (
                  <div className="mt-1">
                    <div className="h-2.5 rounded-full bg-[#e2e6ec] overflow-hidden">
                      <span
                        className="block h-full rounded-full bg-[#0f6d5f]"
                        style={{ width: `${Math.min(100, marginPct)}%` }}
                        title={`Margin ${marginPct.toFixed(1)}%`}
                      />
                    </div>
                    <p className="mt-1 text-xs text-[#5a6675]">Margin {marginPct.toFixed(1).replace('.', ',')}% dari target 22%</p>
                  </div>
                )}
              </div>
            )}
            {(reportData?.cashierBreakdown?.length ?? 0) > 0 && (
              <div className="mt-4 grid gap-2">
                <p className="m-0 text-xs font-semibold uppercase tracking-wide text-[#5a6675]">Penjualan per kasir</p>
                {reportData!.cashierBreakdown!.slice(0, 5).map((row) => (
                  <div key={row.cashierId ?? 'unknown'} className="flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="text-[#5a6675]">{row.cashierName} · {row.transactionCount} trx</span>
                    <strong className="tabular-nums">{formatIDR(row.totalRevenue)}</strong>
                  </div>
                ))}
              </div>
            )}
            {(reportData?.customerBreakdown?.length ?? 0) > 0 && (
            <div className="mt-4 grid gap-2">
              <p className="m-0 text-xs font-semibold uppercase tracking-wide text-[#5a6675]">Penjualan per pelanggan</p>
              {reportData!.customerBreakdown!.slice(0, 5).map((row) => (
                <div key={row.customerId ?? 'unknown'} className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="text-[#5a6675]">{row.customerName} · {row.transactionCount} trx</span>
                  <strong className="tabular-nums">{formatIDR(row.totalRevenue)}</strong>
                </div>
              ))}
            </div>
            )}
            <div className="mt-4 grid gap-2">
              <p className="m-0 text-xs font-semibold uppercase tracking-wide text-[#5a6675]">Penjualan per cabang</p>
              {(reportData?.branchBreakdown?.length ?? 0) === 0 ? (
                <p className="m-0 text-xs text-[#5a6675]">Belum ada data cabang untuk periode ini.</p>
              ) : (
                reportData!.branchBreakdown!.slice(0, 8).map((row) => (
                  <div key={row.branchId} className="flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="text-[#5a6675]">{row.branchName} · {row.transactionCount} trx</span>
                    <strong className="tabular-nums">{formatIDR(row.totalRevenue)}</strong>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Product Table */}
      <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
          <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
            <h2 className="m-0 text-[15px] font-semibold">Kontribusi laba per produk</h2>
            <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#e8eef7] text-[#12507f]">{productPagination.total} produk</span>
          </div>

          {/* Table skeleton */}
          {isLoadingReport && (
            <div className="p-4 grid gap-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-10 bg-[#f7f8fa] rounded-[8px] animate-pulse" />
              ))}
            </div>
          )}

          {/* Empty state */}
          {!isLoadingReport && products.length === 0 && !isErrorReport && (
            <div className="flex flex-col items-center justify-center gap-2 p-8 text-[13px] text-[#5a6675]">
              <Info className="w-5 h-5" />
              <p className="m-0">Belum ada data produk untuk periode ini.</p>
            </div>
          )}

          {/* Populated table */}
          {!isLoadingReport && products.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-[13px]">
                <thead>
                  <tr className="text-xs uppercase tracking-wider text-[#5a6675] bg-[#f7f8fa]">
                    <th scope="col" className="text-left p-3 w-[30%]">Produk</th>
                    <th scope="col" className="text-right p-3 w-[10%]">Qty terjual</th>
                    <th scope="col" className="text-right p-3 w-[17%]">Penjualan</th>
                    <th scope="col" className="text-right p-3 w-[15%]">HPP</th>
                    <th scope="col" className="text-right p-3 w-[15%]">Laba kotor</th>
                    <th scope="col" className="text-right p-3 w-[13%]">Margin</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => {
                    const pMargin = p.revenue > 0 ? (p.grossProfit / p.revenue) * 100 : 0;
                    return (
                      <tr key={p.productId} className="border-b border-[#e2e6ec]">
                        <td className="p-3">
                          <span className="font-semibold">{p.productName}</span>
                          <span className="block text-xs text-[#5a6675] font-mono">{p.sku}</span>
                        </td>
                        <td className="p-3 text-right tabular-nums">{p.quantity}</td>
                        <td className="p-3 text-right tabular-nums">{formatIDR(p.revenue)}</td>
                        <td className="p-3 text-right tabular-nums">{formatIDR(p.cogs)}</td>
                        <td className="p-3 text-right tabular-nums">{formatIDR(p.grossProfit)}</td>
                        <td className="p-3 text-right tabular-nums">{pMargin.toFixed(1).replace('.', ',')}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {!isLoadingReport && productPagination.total > 0 && (
            <TablePagination
              page={productPage}
              pageSize={productPageSize}
              total={productPagination.total}
              totalPages={productPagination.totalPages}
              onPageChange={setProductPage}
              onPageSizeChange={(size) => {
                setProductPageSize(size);
                setProductPage(1);
              }}
            />
          )}
        </section>

      {/* Shift History Section */}
      <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
        <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#5a6675]" />
            <h2 className="m-0 text-[15px] font-semibold">Riwayat tutup kasir</h2>
          </div>
          <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#f7f8fa] text-[#5a6675]">{shiftPagination.total} shift</span>
        </div>

        {isLoadingShifts && (
          <div className="p-4 grid gap-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-[#f7f8fa] rounded-[10px] animate-pulse" />
            ))}
          </div>
        )}

        {!isLoadingShifts && shiftHistory.length === 0 && (
          <div className="flex flex-col items-center gap-2 p-8 text-[13px] text-[#5a6675]">
            <Clock className="w-5 h-5 opacity-40" />
            <p className="m-0">Belum ada shift yang ditutup.</p>
            <p className="m-0 text-xs">Tutup shift dilakukan dari halaman Kasir.</p>
          </div>
        )}

        {!isLoadingShifts && shiftHistory.length > 0 && (
          <ul className="divide-y divide-[#f0f2f5] list-none m-0 p-0">
            {shiftHistory.map((shift) => {
              const isExpanded = expandedShiftId === shift.id;
              const isOk = shift.status === 'ok';
              const absVariance = Math.abs(shift.variance);
              return (
                <li key={shift.id}>
                  <button
                    type="button"
                    onClick={() => setExpandedShiftId(isExpanded ? null : shift.id)}
                    className="w-full flex items-center gap-3 px-4 lg:px-5 py-3.5 text-left hover:bg-[#f7f8fa] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0f6d5f]"
                    aria-expanded={isExpanded}
                  >
                    {/* Status icon */}
                    <span className="flex-none">
                      {isOk
                        ? <CheckCircle2 className="w-4 h-4 text-[#136b3f]" />
                        : <AlertTriangle className="w-4 h-4 text-[#8a5300]" />
                      }
                    </span>

                    {/* Date + time */}
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] font-semibold text-[#182230]">
                        {formatDate(shift.closedAt)}
                        <span className="ml-2 text-[#5a6675] font-normal">{formatTime(shift.closedAt)}</span>
                      </span>
                      <span className="block mt-0.5 text-xs text-[#5a6675]">
                        {shift.transactionCount} transaksi · {formatIDR(shift.totalRevenue)}
                      </span>
                    </span>

                    {/* Variance badge */}
                    <span className={cn(
                      'flex-none px-2 py-1 rounded-full text-xs font-semibold tabular-nums',
                      shift.variance === 0 ? 'bg-[#e3f4e9] text-[#136b3f]' :
                      absVariance <= 10000 ? 'bg-[#fdf0da] text-[#8a5300]' :
                      'bg-[#fbe8e5] text-[#a52b22]'
                    )}>
                      {shift.variance === 0 ? 'Pas' : (shift.variance > 0 ? '+' : '') + formatIDR(shift.variance)}
                    </span>

                    {/* Expand chevron */}
                    <span className="flex-none text-[#8a94a3]">
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </span>
                  </button>

                  {/* Expanded detail */}
                  {isExpanded && (
                    <div className="px-4 lg:px-5 pb-4 grid gap-2 border-t border-[#f0f2f5] bg-[#fafbfc]">
                      <dl className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3 text-[13px]">
                        <div className="p-3 rounded-[8px] bg-white border border-[#e2e6ec]">
                          <dt className="text-xs text-[#5a6675]">Kas seharusnya</dt>
                          <dd className="mt-0.5 font-semibold tabular-nums">{formatIDR(shift.expectedCash)}</dd>
                        </div>
                        <div className="p-3 rounded-[8px] bg-white border border-[#e2e6ec]">
                          <dt className="text-xs text-[#5a6675]">Kas fisik</dt>
                          <dd className="mt-0.5 font-semibold tabular-nums">{formatIDR(shift.physicalCash)}</dd>
                        </div>
                        <div className={cn(
                          'p-3 rounded-[8px] border',
                          shift.variance === 0 ? 'bg-[#e3f4e9] border-[#9ed6b4]' :
                          absVariance <= 10000 ? 'bg-[#fdf0da] border-[#f1c97a]' :
                          'bg-[#fbe8e5] border-[#f5b7b1]'
                        )}>
                          <dt className="text-xs text-[#5a6675]">Selisih</dt>
                          <dd className="mt-0.5 font-semibold tabular-nums">
                            {shift.variance === 0 ? '—' : (shift.variance > 0 ? '+' : '') + formatIDR(shift.variance)}
                          </dd>
                        </div>
                      </dl>
                      {shift.note && (
                        <p className="mt-1 text-xs text-[#5a6675] italic">{shift.note}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <span className={cn(
                          'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium',
                          isOk ? 'bg-[#e3f4e9] text-[#136b3f]' : 'bg-[#fdf0da] text-[#8a5300]'
                        )}>
                          {isOk ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                          {isOk ? 'Ditandai selesai' : 'Perlu ditinjau'}
                        </span>
                        {shift.resolvedAt && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-[#e3f4e9] text-[#136b3f]">
                            <CheckCircle2 className="w-3 h-3" />
                            Ditinjau {shift.resolvedBy ?? 'manajer'} · {formatDate(shift.resolvedAt)}
                          </span>
                        )}
                      </div>
                      {shift.resolutionNote && (
                        <p className="m-0 text-xs text-[#5a6675]">Catatan tinjauan: {shift.resolutionNote}</p>
                      )}
                      {!isOk && !shift.resolvedAt && (
                        <div className="mt-2 grid gap-2 rounded-[8px] border border-[#e2e6ec] bg-white p-3">
                          <textarea
                            value={resolveNote}
                            onChange={(e) => setResolveNote(e.target.value)}
                            placeholder="Catatan verifikasi selisih oleh manajer"
                            className="min-h-[60px] px-3 py-2 text-[13px] border border-[#cbd2dc] rounded-[8px] resize-y focus:outline-none focus:border-[#0f6d5f]"
                          />
                          <button
                            type="button"
                            disabled={resolvingId === shift.id}
                            onClick={() => void handleResolveShift(shift.id)}
                            className="justify-self-start min-h-[36px] px-3 text-xs font-semibold text-white bg-[#0f6d5f] rounded-[8px] hover:opacity-90 disabled:opacity-55 cursor-pointer"
                          >
                            {resolvingId === shift.id ? 'Menyimpan…' : 'Tandai selesai ditinjau'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {!isLoadingShifts && shiftPagination.total > 0 && (
          <TablePagination
            page={shiftPage}
            pageSize={shiftPageSize}
            total={shiftPagination.total}
            totalPages={shiftPagination.totalPages}
            onPageChange={setShiftPage}
            onPageSizeChange={(size) => {
              setShiftPageSize(size);
              setShiftPage(1);
            }}
          />
        )}
      </section>

    </div>
  );
}
