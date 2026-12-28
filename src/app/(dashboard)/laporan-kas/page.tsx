'use client';

import { useEffect, useState } from 'react';
import { Download, Info, RefreshCw } from 'lucide-react';
import { cn, formatIDR } from '@/shared/utils';
import { apiFetch, getSessionInfo } from '@/core/auth/client';
import { useRequireAuth } from '@/core/auth/useRequireAuth';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';
import { applyDateChange, defaultReportRange } from '@/features/reports/reportRange';
import { buildCashCsv } from '@/features/reports/cashCsv';

interface CashRow {
  id: string;
  createdAt: string;
  type: string;
  amount: number;
  note: string | null;
  userName: string | null;
  branchName: string;
}

interface CashReport {
  from: string;
  to: string;
  branchId: string | null;
  summary: {
    openingCash: number;
    cashIn: number;
    cashOut: number;
    cashSales: number;
    totalRevenue: number;
    transactionCount: number;
    paymentBreakdown: { tunai: number; qris: number; kartu: number };
    shiftCount: number;
    expectedCash: number;
    physicalCash: number;
    variance: number;
  };
  rows: CashRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const TYPE_LABEL: Record<string, string> = {
  opening: 'Kas awal',
  in: 'Kas masuk',
  out: 'Kas keluar',
};

const TYPE_BADGE: Record<string, string> = {
  opening: 'bg-[#e8eef7] text-[#12507f]',
  in: 'bg-[#e3f4e9] text-[#136b3f]',
  out: 'bg-[#fbe8e5] text-[#a52b22]',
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

export default function LaporanKasPage() {
  useRequireAuth(['owner']);
  const sessionInfo = getSessionInfo();
  const [initialRange] = useState(() => defaultReportRange());
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [branchScope, setBranchScope] = useState<'current' | 'all'>('current');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [data, setData] = useState<CashReport | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isError, setIsError] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    setPage(1);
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
      page: String(page),
      limit: String(pageSize),
    });
    if (branchScope === 'all') qs.set('branchId', 'all');
    apiFetch(`/api/reports/cash?${qs.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('Non-OK response');
        return res.json() as Promise<CashReport>;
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
  }, [from, to, branchScope, page, pageSize, tick]);

  if (sessionInfo?.role !== 'owner') return null;

  const summary = data?.summary;
  const rows = data?.rows ?? [];
  const pagination = data?.pagination ?? { page: 1, limit: pageSize, total: 0, totalPages: 1 };

  const exportCsv = async () => {
    if (!data || !from || !to || isError) return;
    const allRows: CashRow[] = [];
    let pageNo = 1;
    let totalPages = 1;
    do {
      const qs = new URLSearchParams({
        from: data.from,
        to: data.to,
        page: String(pageNo),
        limit: '100',
      });
      if (data.branchId === null) qs.set('branchId', 'all');
      const res = await apiFetch(`/api/reports/cash?${qs.toString()}`);
      if (!res.ok) return;
      const chunk = (await res.json()) as CashReport;
      allRows.push(...chunk.rows);
      totalPages = chunk.pagination.totalPages;
      pageNo += 1;
    } while (pageNo <= totalPages);
    const csv = buildCashCsv({ from, to, summary: data.summary, rows: allRows });
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `laporan-kas-${from}-${to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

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
          disabled={!data || isLoading || isError}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3 text-[13px] font-medium bg-white border border-[#cbd2dc] rounded-[8px] hover:border-[#0f6d5f] disabled:opacity-50 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> Ekspor CSV
        </button>
      </div>

      {isError && !isLoading && (
        <div className="flex items-center justify-between gap-3 p-4 rounded-[10px] bg-[#fdf0da] text-[#8a5300] text-[13px]">
          <div className="flex gap-2">
            <Info className="w-4 h-4 flex-none mt-0.5" />
            <span>Gagal memuat laporan kas. Periksa koneksi internet dan coba lagi.</span>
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
      <section className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
        {[
          { label: 'Kas awal', value: summary?.openingCash ?? 0, sub: 'Saldo awal laci' },
          {
            label: 'Penjualan tunai',
            value: summary?.cashSales ?? 0,
            sub: `${summary?.transactionCount ?? 0} transaksi`,
          },
          { label: 'Kas masuk', value: summary?.cashIn ?? 0, sub: 'Tambahan kas laci' },
          { label: 'Kas keluar', value: summary?.cashOut ?? 0, sub: 'Pengambilan kas laci' },
          {
            label: 'Selisih shift',
            value: summary?.variance ?? 0,
            sub: `${summary?.shiftCount ?? 0} shift · fisik ${formatIDR(summary?.physicalCash ?? 0)}`,
          },
        ].map((card) => (
          <div key={card.label} className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
            <span className="text-xs text-[#5a6675]">{card.label}</span>
            <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{formatIDR(card.value)}</p>
            <span className="text-xs text-[#5a6675]">{card.sub}</span>
          </div>
        ))}
      </section>

      {/* Mutation table */}
      <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
        <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
          <h2 className="m-0 text-[15px] font-semibold">Mutasi kas laci</h2>
          <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#f7f8fa] text-[#5a6675]">
            {pagination.total} mutasi
          </span>
        </div>

        {isLoading && (
          <div className="p-4 grid gap-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 bg-[#f7f8fa] rounded-[8px] animate-pulse" />
            ))}
          </div>
        )}

        {!isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 p-8 text-[13px] text-[#5a6675]">
            <Info className="w-5 h-5" />
            <p className="m-0">Belum ada mutasi kas pada periode ini.</p>
          </div>
        )}

        {!isLoading && rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead>
                <tr className="text-xs uppercase tracking-wider text-[#5a6675] bg-[#f7f8fa]">
                  <th scope="col" className="text-left p-3">Tanggal</th>
                  <th scope="col" className="text-left p-3">Tipe</th>
                  <th scope="col" className="text-left p-3">Keterangan</th>
                  <th scope="col" className="text-left p-3">Petugas</th>
                  {branchScope === 'all' && <th scope="col" className="text-left p-3">Cabang</th>}
                  <th scope="col" className="text-right p-3">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b border-[#e2e6ec]">
                    <td className="p-3 whitespace-nowrap tabular-nums">{formatDateTime(row.createdAt)}</td>
                    <td className="p-3">
                      <span className={cn('inline-flex px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap', TYPE_BADGE[row.type] ?? 'bg-[#f7f8fa] text-[#5a6675]')}>
                        {TYPE_LABEL[row.type] ?? row.type}
                      </span>
                    </td>
                    <td className="p-3 text-[#5a6675]">{row.note || '—'}</td>
                    <td className="p-3 text-[#5a6675]">{row.userName || '—'}</td>
                    {branchScope === 'all' && <td className="p-3 text-[#5a6675]">{row.branchName}</td>}
                    <td className="p-3 text-right tabular-nums font-semibold whitespace-nowrap">
                      {row.type === 'out' ? '−' : '+'}
                      {formatIDR(row.amount)}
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
            }}
          />
        )}
      </section>
    </div>
  );
}
