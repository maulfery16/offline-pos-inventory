'use client';

import { useState, useEffect } from 'react';
import { Info, RefreshCw, Clock, CheckCircle2, AlertTriangle, ChevronDown, ChevronUp, Download } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/shared/utils';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/shared/components/ui/dialog';
import { apiFetch, getSessionInfo, getTenantInfo } from '@/core/auth/client';
import { formatIDR } from '@/shared/utils';

type Period = 'today' | 'week' | 'month';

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
  totalCOGS: number;
  grossProfit: number;
  grossMarginPct: string;
  transactionCount: number;
  paymentBreakdown: { tunai: number; qris: number; kartu: number };
  items: ReportItem[];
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

function wibDate(ms: number): string {
  return new Date(ms + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function getPeriodRange(period: Period): { from: string; to: string } {
  const today = wibDate(Date.now());
  const startOfTodayWib = new Date(`${today}T00:00:00+07:00`).getTime();
  const days = period === 'today' ? 0 : period === 'week' ? 6 : 29;
  return {
    from: wibDate(startOfTodayWib - days * 86_400_000),
    to: today,
  };
}

function periodLabel(period: Period) {
  if (period === 'today') return 'Hari ini';
  if (period === 'week') return '7 hari';
  return '30 hari';
}

export default function LaporanPage() {
  const sessionInfo = getSessionInfo();
  const [period, setPeriod] = useState<Period>('week');
  const [branchScope, setBranchScope] = useState<'current' | 'all'>('current');
  const [resolveNote, setResolveNote] = useState('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [shiftCash, setShiftCash] = useState<number | ''>('');
  const [shiftNote, setShiftNote] = useState('');
  const [showShiftDialog, setShowShiftDialog] = useState(false);
  const [shiftResult, setShiftResult] = useState<'ok' | 'review' | null>(null);
  const [isClosingShift, setIsClosingShift] = useState(false);

  const [reportData, setReportData] = useState<ReportData | null>(null);
  const [isLoadingReport, setIsLoadingReport] = useState(false);
  const [isErrorReport, setIsErrorReport] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [shiftHistory, setShiftHistory] = useState<ShiftReport[]>([]);
  const [openShift, setOpenShift] = useState<{
    expectedCash: number;
    totalRevenue: number;
    transactionCount: number;
    paymentBreakdown: { tunai: number; qris: number; kartu: number; other: number };
  } | null>(null);
  const [isLoadingShifts, setIsLoadingShifts] = useState(false);
  const [expandedShiftId, setExpandedShiftId] = useState<string | null>(null);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const fetchShiftHistory = () => {
    setIsLoadingShifts(true);
    apiFetch('/api/reports/shift?limit=20')
      .then((r) => r.ok ? r.json() : null)
      .then((data) => { if (data?.data) setShiftHistory(data.data); })
      .catch(() => {})
      .finally(() => setIsLoadingShifts(false));
  };

  const fetchOpenShift = () => {
    if (!isOnline) return;
    apiFetch('/api/reports/shift/open')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setOpenShift(data);
      })
      .catch(() => {});
  };

  const fetchReport = () => {
    if (!isOnline) return;
    const { from, to } = getPeriodRange(period);
    setIsLoadingReport(true);
    setIsErrorReport(false);
    const scopeQuery = sessionInfo?.role === 'owner' && branchScope === 'all' ? '&branchId=all' : '';
    apiFetch(`/api/reports/profit?from=${from}&to=${to}${scopeQuery}`)
      .then((res) => {
        if (!res.ok) throw new Error('Non-OK response');
        return res.json();
      })
      .then((json: ReportData) => setReportData(json))
      .catch(() => setIsErrorReport(true))
      .finally(() => setIsLoadingReport(false));
  };

  useEffect(() => {
    fetchReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, isOnline, branchScope]);

  useEffect(() => {
    if (isOnline) {
      fetchShiftHistory();
      fetchOpenShift();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  // Derived values from API response
  const totalRevenue = reportData?.totalRevenue ?? 0;
  const totalCOGS = reportData?.totalCOGS ?? 0;
  const grossProfit = reportData?.grossProfit ?? 0;
  const marginPct = reportData ? parseFloat(reportData.grossMarginPct) : 0;
  const trxCount = reportData?.transactionCount ?? 0;
  const products = reportData?.items ?? [];
  const basket = trxCount > 0 ? totalRevenue / trxCount : 0;

  // Shift reconciliation — same open-shift source as the server close handler
  const expectedCash = openShift?.expectedCash ?? 0;
  const qrisAmount   = openShift?.paymentBreakdown.qris ?? 0;
  const cardAmount   = openShift?.paymentBreakdown.kartu ?? 0;
  const shiftTrxCount = openShift?.transactionCount ?? 0;
  const cashValue    = typeof shiftCash === 'number' ? shiftCash : 0;
  const variance     = cashValue - expectedCash;

  const handleShiftClose = async () => {
    if (!isOnline) {
      toast.error('Tutup kasir membutuhkan koneksi internet.');
      return;
    }
    const cashAmount = typeof shiftCash === 'number' ? shiftCash : 0;
    setIsClosingShift(true);
    try {
      const res = await apiFetch('/api/reports/shift/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cashAmount, note: shiftNote }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Gagal menutup kasir');
      }
      const result = (await res.json()) as { status: 'ok' | 'review' };
      setShiftResult(result.status);
      setShowShiftDialog(true);
      fetchShiftHistory();
      fetchOpenShift();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Terjadi kesalahan saat menutup kasir.');
    } finally {
      setIsClosingShift(false);
    }
  };

  const exportCsv = () => {
    if (!reportData) return;
    const lines = [
      ['Tanggal', getPeriodRange(period).from + ' s/d ' + getPeriodRange(period).to].join(','),
      ['Total Penjualan', reportData.totalRevenue].join(','),
      ['HPP', reportData.totalCOGS].join(','),
      ['Laba Kotor', reportData.grossProfit].join(','),
      ['Margin %', reportData.grossMarginPct].join(','),
      ['Jumlah Transaksi', reportData.transactionCount].join(','),
      '',
      'SKU,Nama Produk,Qty,Penjualan,HPP,Laba Kotor',
      ...reportData.items.map((item) =>
        [item.sku, `"${item.productName.replace(/"/g, '""')}"`, item.quantity, item.revenue, item.cogs, item.grossProfit].join(','),
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `laporan-laba-${getPeriodRange(period).from}-${getPeriodRange(period).to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleResolveShift = async (id: string) => {
    if (!isOnline) {
      toast.error('Verifikasi shift membutuhkan koneksi internet.');
      return;
    }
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

  return (
    <div className="grid gap-6">
      {/* Offline banner */}
      {!isOnline && (
        <div className="flex gap-2 p-3 rounded-[10px] bg-[#fdf0da] text-[#8a5300] text-[13px]">
          <Info className="w-4 h-4 flex-none mt-0.5" />
          <span>Data tidak tersedia offline. Sambungkan ke internet untuk memuat laporan terbaru.</span>
        </div>
      )}

      {/* Period actions: owner branch scope, CSV export, print */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {sessionInfo?.role === 'owner' && (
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
          )}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={exportCsv} disabled={!reportData} className="inline-flex items-center gap-1.5 min-h-[38px] px-3 text-[13px] font-medium bg-white border border-[#cbd2dc] rounded-[8px] hover:border-[#0f6d5f] disabled:opacity-50 cursor-pointer">
            <Download className="w-3.5 h-3.5" /> Ekspor CSV
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 min-h-[38px] px-3 text-[13px] font-medium bg-white border border-[#cbd2dc] rounded-[8px] hover:border-[#0f6d5f] cursor-pointer">
            Cetak
          </button>
        </div>
      </div>

      {/* Error state */}
      {isOnline && isErrorReport && !isLoadingReport && (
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
      {isOnline && isLoadingReport && (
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
            <span className="text-xs text-[#5a6675]">{trxCount} transaksi · {periodLabel(period)}</span>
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
            <div className="flex flex-wrap gap-1 p-1 mb-4 bg-[#f7f8fa] rounded-[10px]">
              {([
                { key: 'today' as Period, label: 'Hari ini' },
                { key: 'week' as Period, label: '7 hari' },
                { key: 'month' as Period, label: '30 hari' },
              ]).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setPeriod(p.key)}
                  aria-pressed={period === p.key}
                  className={cn(
                    'min-h-[38px] px-3 text-[13px] font-medium rounded-[6px] cursor-pointer transition-colors',
                    period === p.key ? 'bg-white text-[#182230] font-semibold shadow-sm' : 'text-[#5a6675]'
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>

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
                    Total {formatIDR(totalRevenue)} penjualan · {formatIDR(grossProfit)} laba kotor · {periodLabel(period)}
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

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_minmax(300px,360px)] gap-6 items-start">
        {/* Product Table */}
        <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
          <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
            <h2 className="m-0 text-[15px] font-semibold">Kontribusi laba per produk</h2>
            <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#e8eef7] text-[#12507f]">{products.length} produk</span>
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
        </section>

        {/* Shift Reconciliation */}
        <aside className="bg-white border border-[#e2e6ec] rounded-[14px]">
          <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
            <h2 className="m-0 text-[15px] font-semibold">Rekonsiliasi tutup kasir</h2>
            <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#e8eef7] text-[#12507f]">Shift terbuka</span>
          </div>
          <div className="p-4 lg:p-5">
            <p className="text-[13px] text-[#5a6675]">{sessionInfo?.userName ?? 'Kasir'} · {getTenantInfo()?.branchName ?? 'Cabang'} · {shiftTrxCount} transaksi shift terbuka</p>
            <ul className="mt-3 grid gap-2 list-none m-0 p-0 text-[13px]">
              <li className="flex items-baseline justify-between text-[#5a6675]">
                <span>Kas seharusnya (tunai)</span>
                <strong className="text-[#182230] tabular-nums">{formatIDR(expectedCash)}</strong>
              </li>
              {qrisAmount > 0 && (
                <li className="flex items-baseline justify-between text-[#5a6675]">
                  <span>Pembayaran QRIS</span>
                  <strong className="text-[#182230] tabular-nums">{formatIDR(qrisAmount)}</strong>
                </li>
              )}
              {cardAmount > 0 && (
                <li className="flex items-baseline justify-between text-[#5a6675]">
                  <span>Kartu debit/kredit</span>
                  <strong className="text-[#182230] tabular-nums">{formatIDR(cardAmount)}</strong>
                </li>
              )}
            </ul>
            <div className="mt-3 grid gap-1.5">
              <label htmlFor="shift-cash" className="text-xs font-medium text-[#5a6675]">Kas fisik hasil hitung</label>
              <input
                id="shift-cash"
                type="number"
                min={0}
                step={1000}
                value={shiftCash}
                onChange={(e) => setShiftCash(e.target.value ? Number(e.target.value) : '')}
                placeholder="0"
                className="min-h-[44px] px-3 text-[15px] tabular-nums border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]"
              />
            </div>
            <div className="mt-3 grid gap-1.5">
              <label htmlFor="shift-note" className="text-xs font-medium text-[#5a6675]">Catatan selisih (opsional)</label>
              <textarea
                id="shift-note"
                value={shiftNote}
                onChange={(e) => setShiftNote(e.target.value)}
                placeholder="Misal: selisih Rp5.000 karena pembulatan kembalian."
                className="min-h-[76px] px-3 py-2 text-[15px] border border-[#cbd2dc] rounded-[10px] resize-y focus:outline-none focus:border-[#0f6d5f]"
              />
            </div>
            <div className="mt-3 pt-3 border-t border-[#e2e6ec] flex items-baseline justify-between text-[15px] font-bold text-[#182230]">
              <span>Selisih</span>
              <strong className={cn(
                'text-lg tabular-nums',
                variance === 0 ? 'text-[#136b3f]' : variance > 0 ? 'text-[#12507f]' : 'text-[#a52b22]'
              )}>
                {formatIDR(variance)}
              </strong>
            </div>
            <p className={cn(
              'mt-2 text-xs font-medium',
              shiftCash === '' ? 'text-[#5a6675]' :
              variance === 0 ? 'text-[#136b3f]' :
              Math.abs(variance) <= 10000 ? 'text-[#8a5300]' : 'text-[#a52b22]'
            )}>
              {shiftCash === '' ? 'Masukkan jumlah kas fisik untuk menghitung selisih.' :
               variance === 0 ? 'Kas fisik sama dengan catatan sistem. Aman untuk ditutup.' :
               Math.abs(variance) <= 10000 ? 'Selisih dalam batas toleransi Rp10.000. Tetap beri catatan bila perlu.' :
               'Selisih melebihi toleransi Rp10.000. Tandai perlu ditinjau agar tercatat di laporan.'}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleShiftClose}
                disabled={isClosingShift || shiftCash === ''}
                className="min-h-[42px] px-4 text-[13px] font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:bg-[#0b564a] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isClosingShift ? 'Menutup…' : 'Tutup shift'}
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Shift History Section */}
      <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
        <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#5a6675]" />
            <h2 className="m-0 text-[15px] font-semibold">Riwayat tutup kasir</h2>
          </div>
          <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#f7f8fa] text-[#5a6675]">{shiftHistory.length} shift</span>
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
            <p className="m-0 text-xs">Gunakan form rekonsiliasi di atas (pilih “Hari ini”) untuk menutup shift.</p>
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
      </section>

      {/* Shift Result Dialog */}
      <Dialog open={showShiftDialog && !!shiftResult} onOpenChange={(open) => { if (!open) { setShowShiftDialog(false); setShiftResult(null); } }}>
        <DialogContent className="w-[min(460px,92vw)] max-w-none gap-0 p-0 bg-white border-[#e2e6ec] rounded-[14px] shadow-none">
          {shiftResult && (
            <>
              <div className="p-5 grid gap-3">
                <DialogTitle className="m-0 text-lg font-bold">
                  {shiftResult === 'ok' ? 'Shift berhasil ditutup' : 'Selisih perlu ditinjau'}
                </DialogTitle>
                <ul className="grid gap-2 list-none m-0 p-0 text-[13px]">
                  <li className="flex items-center justify-between p-3 border border-[#e2e6ec] rounded-[10px] bg-[#f7f8fa]">
                    <strong>Kas seharusnya</strong>
                    <span className="tabular-nums">{formatIDR(expectedCash)}</span>
                  </li>
                  <li className="flex items-center justify-between p-3 border border-[#e2e6ec] rounded-[10px] bg-[#f7f8fa]">
                    <strong>Kas fisik</strong>
                    <span className="tabular-nums">{formatIDR(cashValue)}</span>
                  </li>
                  <li className="flex items-center justify-between p-3 border border-[#e2e6ec] rounded-[10px] bg-[#f7f8fa]">
                    <strong>Selisih</strong>
                    <span className={cn('tabular-nums font-semibold', variance < 0 ? 'text-[#a52b22]' : variance > 0 ? 'text-[#136b3f]' : '')}>
                      {formatIDR(variance)}
                    </span>
                  </li>
                </ul>
                <DialogDescription className="text-xs text-[#5a6675] m-0">
                  {shiftResult === 'ok'
                    ? 'Shift ditandai selesai dan siap untuk rekap harian.'
                    : 'Shift ditandai perlu ditinjau. Manajer akan memverifikasi selisih.'}
                </DialogDescription>
              </div>
              <div className="flex justify-end gap-2 p-4 lg:p-5 border-t border-[#e2e6ec] bg-[#f7f8fa]">
                <button
                  type="button"
                  onClick={() => { setShowShiftDialog(false); setShiftResult(null); }}
                  className="min-h-[42px] px-4 text-[13px] font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:bg-[#0b564a] cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
