'use client';

import { useCallback, useEffect, useRef, useState, startTransition } from 'react';
import { RefreshCw, Search, Ban } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/core/auth/client';
import { useAuthPayload } from '@/core/auth/useAuthPayload';
import { useRequireAuth } from '@/core/auth/useRequireAuth';
import { formatIDR } from '@/shared/utils';
import { cn } from '@/shared/utils';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import { DEFAULT_PAGE_SIZE, type PageSize } from '@/shared/utils/pagination';
import { ExportMenu } from '@/shared/components/ExportMenu';
import type { ExportFormat } from '@/shared/export/browser';
import { useExportDocument } from '@/shared/export/useExportDocument';
import { buildTransactionHistoryExport } from '@/features/reports/transactionHistoryExport';
import { fetchAllTransactionRows } from '@/features/reports/transactionHistoryRows';

interface TransactionRow {
  id: string;
  receiptNumber: string;
  transactionDate: string;
  totalAmount: number;
  discountAmount: number;
  roundingAmount: number;
  paymentMethod: string;
  paymentReference: string | null;
  status: string;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  cashierName: string;
  customerName: string;
  itemCount: number;
  totalQty: number;
}

export default function TransactionHistoryPage() {
  useRequireAuth(['owner']);
  const auth = useAuthPayload();
  const authRole = auth?.role;
  const [rows, setRows] = useState<TransactionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [branchScope, setBranchScope] = useState<'current' | 'all'>('current');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(DEFAULT_PAGE_SIZE);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [voidTarget, setVoidTarget] = useState<TransactionRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);
  const requestIdRef = useRef(0);
  const { exporting, run } = useExportDocument();

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
      });
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      if (authRole === 'owner' && branchScope === 'all') qs.set('branchId', 'all');
      const res = await apiFetch(`/api/transactions?${qs.toString()}`);
      if (!res.ok) throw new Error('Gagal memuat transaksi');
      const json = (await res.json()) as {
        data: TransactionRow[];
        pagination?: { total: number; totalPages: number };
      };
      if (requestId !== requestIdRef.current) return;
      setRows(json.data ?? []);
      setTotal(json.pagination?.total ?? json.data?.length ?? 0);
      setTotalPages(json.pagination?.totalPages ?? 1);
    } catch (err) {
      if (requestId === requestIdRef.current) {
        toast.error(err instanceof Error ? err.message : 'Gagal memuat transaksi');
      }
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [from, to, authRole, branchScope, page, pageSize, debouncedSearch]);

  useEffect(() => {
    startTransition(() => {
      if (authRole === 'owner') void load();
    });
  }, [authRole, load]);

  const exportReport = (format: ExportFormat) =>
    run(format, async () => {
      const allRows = await fetchAllTransactionRows({
        from,
        to,
        search: debouncedSearch,
        allBranches: branchScope === 'all',
      });
      return buildTransactionHistoryExport({
        from,
        to,
        scopeLabel: branchScope === 'all' ? 'Semua cabang' : 'Cabang ini',
        rows: allRows,
      });
    });

  async function submitVoid() {
    if (!voidTarget) return;
    if (!voidReason.trim()) {
      toast.error('Alasan void wajib diisi');
      return;
    }
    setVoiding(true);
    try {
      const res = await apiFetch(`/api/transactions/${voidTarget.id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Gagal void transaksi');
      toast.success('Transaksi di-void dan stok batch dikembalikan.');
      setVoidTarget(null);
      setVoidReason('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal void transaksi');
    } finally {
      setVoiding(false);
    }
  }

  if (!auth || auth.role !== 'owner') return null;

  return (
    <div className="grid gap-6">
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#e2e6ec] px-5 py-4">
          <div>
            <h2 className="m-0 text-[15px] font-semibold text-[#182230]">Riwayat transaksi</h2>
            <p className="m-0 mt-0.5 text-[12px] text-[#5a6675]">
              Daftar penjualan. Void mengembalikan stok batch dan mencatat audit log.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} aria-label="Dari tanggal" className="min-h-[38px] rounded-[8px] border border-[#cbd2dc] px-2.5 text-[13px]" />
            <span className="text-xs text-[#8a94a3]">s/d</span>
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} aria-label="Sampai tanggal" className="min-h-[38px] rounded-[8px] border border-[#cbd2dc] px-2.5 text-[13px]" />
            {auth.role === 'owner' && (
              <div className="flex gap-1 rounded-[8px] bg-[#f7f8fa] p-1">
                <button type="button" onClick={() => { setBranchScope('current'); setPage(1); }} className={cn('rounded-[6px] px-2.5 py-1 text-xs font-medium cursor-pointer', branchScope === 'current' ? 'bg-white shadow-sm font-semibold' : 'text-[#5a6675]')}>Cabang ini</button>
                <button type="button" onClick={() => { setBranchScope('all'); setPage(1); }} className={cn('rounded-[6px] px-2.5 py-1 text-xs font-medium cursor-pointer', branchScope === 'all' ? 'bg-white shadow-sm font-semibold' : 'text-[#5a6675]')}>Semua</button>
              </div>
            )}
            <button type="button" onClick={() => void load()} className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[8px] border border-[#cbd2dc] px-3 text-[13px] font-medium text-[#5a6675] hover:border-[#0f6d5f] cursor-pointer">
              <RefreshCw className="h-3.5 w-3.5" /> Muat
            </button>
            <ExportMenu
              onExport={exportReport}
              disabled={loading}
              busy={exporting !== null}
            />
          </div>
        </div>

        <div className="border-b border-[#e2e6ec] px-5 py-3">
          <div className="relative max-w-[320px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a94a3]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor struk, kasir, pelanggan…"
              aria-label="Cari transaksi"
              className="min-h-[38px] w-full rounded-[8px] border border-[#cbd2dc] pl-9 pr-3 text-[13px] focus:outline-none focus:border-[#0f6d5f]"
            />
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-16 text-[13px] text-[#5a6675]">Memuat transaksi…</div>
        ) : rows.length === 0 ? (
          <div className="flex justify-center py-16 text-[13px] text-[#5a6675]">
            {search.trim() ? 'Tidak ada transaksi yang cocok.' : 'Belum ada transaksi.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-[13px]">
              <thead>
                <tr className="border-b border-[#e2e6ec] bg-[#f8fafc] text-left text-[11px] uppercase tracking-wide text-[#5a6675]">
                  <th className="px-5 py-3 font-medium">Struk</th>
                  <th className="px-3 py-3 font-medium">Waktu</th>
                  <th className="px-3 py-3 font-medium">Kasir / Pelanggan</th>
                  <th className="px-3 py-3 font-medium">Bayar</th>
                  <th className="px-3 py-3 text-right font-medium">Total</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e6ec]">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#f8fafc]">
                    <td className="px-5 py-3">
                      <span className="block font-semibold tabular-nums text-[#182230]">{row.receiptNumber}</span>
                      <span className="text-[11px] text-[#8a94a3]">{row.totalQty} item · {row.itemCount} baris</span>
                    </td>
                    <td className="px-3 py-3 text-[#5a6675]">{new Date(row.transactionDate).toLocaleString('id-ID')}</td>
                    <td className="px-3 py-3">
                      <span className="block text-[#182230]">{row.cashierName}</span>
                      <span className="text-[11px] text-[#8a94a3]">{row.customerName}</span>
                    </td>
                    <td className="px-3 py-3 text-[#5a6675]">
                      <span className="capitalize">{row.paymentMethod}</span>
                      {row.paymentReference ? <span className="block text-[11px]">Ref: {row.paymentReference}</span> : null}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatIDR(row.totalAmount)}</td>
                    <td className="px-3 py-3">
                      {row.status === 'void' ? (
                        <span className="inline-flex rounded-full bg-[#fbe8e5] px-2 py-0.5 text-[11px] font-medium text-[#a52b22]">Void</span>
                      ) : (
                        <span className="inline-flex rounded-full bg-[#e3f4e9] px-2 py-0.5 text-[11px] font-medium text-[#136b3f]">Posted</span>
                      )}
                      {row.status === 'void' && row.voidReason && (
                        <span className="mt-1 block max-w-[180px] text-[11px] text-[#8a94a3]">{row.voidReason}</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {row.status !== 'void' ? (
                        <button
                          type="button"
                          onClick={() => { setVoidTarget(row); setVoidReason(''); }}
                          className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] font-medium text-[#a52b22] hover:border-[#a52b22] cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" /> Void
                        </button>
                      ) : (
                        <span className="text-[12px] text-[#8a94a3]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && total > 0 && (
          <TablePagination
            page={page}
            pageSize={pageSize}
            total={total}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        )}
      </div>

      {voidTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          <div role="dialog" aria-modal="true" aria-labelledby="void-tx-title" className="w-[min(440px,92vw)] rounded-[14px] border border-[#e2e6ec] bg-white">
            <div className="grid gap-3 p-5">
              <h2 id="void-tx-title" className="m-0 text-lg font-bold">Void transaksi {voidTarget.receiptNumber}?</h2>
              <p className="m-0 text-xs text-[#5a6675]">
                Stok dari batch yang terjual akan dikembalikan. Tindakan ini tercatat di audit log dan tidak bisa dibatalkan.
              </p>
              <textarea
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Alasan void (wajib)"
                aria-label="Alasan void transaksi"
                className="min-h-[80px] rounded-[10px] border border-[#cbd2dc] px-3 py-2 text-sm focus:outline-none focus:border-[#0f6d5f]"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
              <button type="button" onClick={() => setVoidTarget(null)} className="min-h-[42px] rounded-[10px] border border-[#cbd2dc] bg-white px-4 text-sm font-semibold hover:border-[#0f6d5f] cursor-pointer">Batal</button>
              <button type="button" disabled={voiding} onClick={() => void submitVoid()} className="min-h-[42px] rounded-[10px] border border-[#a52b22] bg-[#a52b22] px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-55 cursor-pointer">
                {voiding ? 'Memproses…' : 'Void transaksi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
