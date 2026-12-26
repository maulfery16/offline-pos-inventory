'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft, ArrowRightLeft, Ban, CheckCircle2, Loader2, RotateCcw, Search, TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';

import { useInventoryBatches } from '@/features/inventory/hooks/useInventoryBatches';
import { useKeyboardScanner } from '@/features/pos/hardware/useKeyboardScanner';
import { apiFetch, decodeSessionRole, getSessionInfo } from '@/core/auth/client';
import { cn, formatDate } from '@/shared/utils';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle,
} from '@/shared/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/shared/components/ui/select';

interface BatchRow {
  batchId: string;
  productId: string;
  productName: string;
  sku: string;
  unitId: string | null;
  unitCode: string;
  batchNumber: string;
  expiryDate: Date | null;
  currentQty: number;
}

interface HistoryEntry {
  id: string;
  documentNumber: string;
  transferDate: string;
  fromName: string;
  toName: string;
  direction: 'in' | 'out';
  userName: string | null;
  notes: string | null;
  status: string;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  rows: number;
  totalQty: number;
}

interface Conflict {
  batchId: string;
  productName: string;
  batchNumber: string | null;
  requestedQty: number;
  availableQty: number;
}

interface BranchOption {
  id: string;
  name: string;
  code: string;
}

const todayInput = (): string => {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

export default function TransferGudangPage() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const {
    rows: batchRows,
    pagination,
    isLoading: stockLoading,
    error: stockError,
    refetch: refetchStock,
  } = useInventoryBatches({
    page,
    limit: pageSize,
    search: debouncedSearch,
    positiveOnly: true,
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  useKeyboardScanner((code) => {
    setSearch(code);
    setPage(1);
  }, { captureInputs: true, minLength: 4 });

  const [isAdmin, setIsAdmin] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  useEffect(() => {
    const role = decodeSessionRole();
    if (role === 'admin' || role === 'owner') {
      setIsAdmin(true);
      setIsOwner(role === 'owner');
    } else router.replace('/inventaris');
  }, [router]);

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [toBranchId, setToBranchId] = useState('');
  const [transferDate, setTransferDate] = useState(todayInput);
  const [notes, setNotes] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [knownRows, setKnownRows] = useState<Record<string, BatchRow>>({});
  const [attempted, setAttempted] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const requestIdRef = useRef(crypto.randomUUID());
  const [result, setResult] = useState<{ documentNumber: string; totalQty: number; rows: number; toBranch: string } | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [conflictMessage, setConflictMessage] = useState('');

  const [history, setHistory] = useState<{
    data: HistoryEntry[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  } | null>(null);
  const [historyPageSize, setHistoryPageSize] = useState<PageSize>(10);
  const [historyError, setHistoryError] = useState(false);
  const [voidTarget, setVoidTarget] = useState<HistoryEntry | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);
  const [voidError, setVoidError] = useState('');

  const currentBranchId =
    getSessionInfo()?.branchId ?? '';

  useEffect(() => {
    apiFetch('/api/branches?limit=200')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('failed'))))
      .then((json: { data?: BranchOption[] }) =>
        setBranches((json.data ?? []).filter((branch) => branch.id !== currentBranchId)),
      )
      .catch(() => setBranches([]));
  }, [currentBranchId]);

  const batchRowMap = useMemo(() => {
    const next: Record<string, BatchRow> = {};
    for (const row of batchRows) {
      if (!row.batchId) continue;
      next[row.batchId] = {
        batchId: row.batchId,
        productId: row.productId,
        productName: row.productName,
        sku: row.sku,
        unitId: row.unitId,
        unitCode: row.unitCode ?? 'unit',
        batchNumber: row.batchNumber ?? '',
        expiryDate: row.expiryDate ? new Date(row.expiryDate) : null,
        currentQty: row.currentQty,
      };
    }
    return next;
  }, [batchRows]);

  const rows = useMemo(() => Object.values(batchRowMap), [batchRowMap]);

  useEffect(() => {
    if (Object.keys(batchRowMap).length === 0) return;
    setKnownRows((prev) => ({ ...prev, ...batchRowMap }));
  }, [batchRowMap]);

  const loadHistory = useCallback(async (targetPage = 1, targetSize = historyPageSize) => {
    setHistoryError(false);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(targetSize),
      });
      const res = await apiFetch(`/api/inventory/transfer?${params.toString()}`);
      if (!res.ok) throw new Error('failed');
      setHistory(await res.json());
    } catch {
      setHistoryError(true);
    }
  }, [historyPageSize]);

  useEffect(() => {
    if (isAdmin) void loadHistory();
  }, [isAdmin, loadHistory]);

  const readQty = (value?: string): number | null => {
    if (!value || !/^\d+$/.test(value.trim())) return null;
    return Number(value);
  };

  const selectedRows = Object.values(knownRows).filter((row) => {
    const value = qty[row.batchId];
    return value !== undefined && value.trim() !== '';
  });

  const invalidKeys = Object.values(knownRows)
    .filter((row) => {
      const value = qty[row.batchId];
      if (value === undefined || value.trim() === '') return false;
      const parsed = readQty(value);
      return parsed === null || parsed < 1 || parsed > row.currentQty;
    })
    .map((row) => row.batchId);

  const totalQty = selectedRows.reduce(
    (sum, row) => sum + (readQty(qty[row.batchId]) ?? 0),
    0,
  );

  const filteredRows = rows;

  const validationMessage = (() => {
    if (!toBranchId) return 'Cabang tujuan wajib dipilih.';
    if (!transferDate) return 'Tanggal transfer wajib diisi.';
    if (selectedRows.length === 0) return 'Isi qty minimal satu batch.';
    if (invalidKeys.length > 0) return 'Qty harus bilangan bulat antara 1 dan stok batch.';
    return '';
  })();

  const requestPosting = () => {
    if (!isOwner) {
      toast.error('Transfer antar cabang hanya dapat dilakukan owner.');
      return;
    }
    setAttempted(true);
    if (validationMessage) return;
    setConfirmOpen(true);
  };

  const postTransfer = async () => {
    setIsPosting(true);
    try {
      const res = await apiFetch('/api/inventory/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: requestIdRef.current,
          toBranchId,
          transferDate,
          notes: notes.trim() || undefined,
          rows: selectedRows.map((row) => ({
            batchId: row.batchId,
            qty: readQty(qty[row.batchId]),
          })),
        }),
      });

      if (res.status === 409) {
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          conflicts?: Conflict[];
        };
        setConflictMessage(data.error ?? 'Qty melebihi stok batch.');
        setConflicts(data.conflicts ?? []);
        setConfirmOpen(false);
        return;
      }
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Gagal menyimpan transfer');
      }

      const data = (await res.json()) as {
        documentNumber: string;
        totalQty: number;
        rows: number;
        toBranch: string;
      };
      setResult(data);
      setConfirmOpen(false);
      setQty({});
      setKnownRows({});
      setAttempted(false);
      requestIdRef.current = crypto.randomUUID();
      toast.success(`Transfer ${data.documentNumber} tersimpan.`);
      await refetchStock();
      void loadHistory();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan transfer');
    } finally {
      setIsPosting(false);
    }
  };

  const submitVoid = async () => {
    if (!voidTarget) return;
    if (!voidReason.trim()) {
      setVoidError('Alasan pembatalan wajib diisi.');
      return;
    }
    setIsVoiding(true);
    setVoidError('');
    try {
      const res = await apiFetch(`/api/inventory/transfer/${voidTarget.id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Gagal membatalkan transfer');
      }
      toast.success(`Transfer ${voidTarget.documentNumber} dibatalkan.`);
      setVoidTarget(null);
      setVoidReason('');
      setHistory(null);
      await loadHistory();
      await refetchStock();
    } catch (error) {
      setVoidError(error instanceof Error ? error.message : 'Gagal membatalkan transfer');
    } finally {
      setIsVoiding(false);
    }
  };

  if (!isAdmin) return null;

  const destination = branches.find((branch) => branch.id === toBranchId);

  return (
    <div className="grid gap-6 min-w-0 [&>*]:min-w-0">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/inventaris"
            className="inline-flex items-center gap-1 rounded-[6px] text-xs font-medium text-[#5a6675] hover:text-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Inventaris
          </Link>
          <h2 className="m-0 mt-2 text-[15px] font-semibold text-[#182230]">Transfer gudang</h2>
          <p className="m-0 mt-1 text-[13px] text-[#5a6675]">
            Pindahkan batch ke cabang lain. Stok keluar di cabang asal dan masuk ke cabang tujuan.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void refetchStock();
            void loadHistory();
          }}
          className="inline-flex min-h-[38px] items-center gap-2 rounded-[10px] border border-[#cbd2dc] bg-white px-3 text-[13px] font-medium text-[#475569] hover:border-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Muat ulang
        </button>
      </section>

      {!isOwner && (
        <div role="alert" className="rounded-[14px] border border-[#f0d9b3] bg-[#fdf0da] px-4 py-3 text-[13px] text-[#8a5300]">
          Transfer antar cabang hanya dapat dilakukan owner. Anda tetap dapat melihat riwayat transfer cabang ini.
        </div>
      )}

      {stockError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-[14px] border border-[#e8b4ae] bg-[#fbe8e5] px-4 py-3 text-[13px] text-[#a52b22]">
          <span>{stockError}</span>
          <button type="button" onClick={() => void refetchStock()} className="rounded-[8px] border border-[#a52b22] px-3 py-1.5 text-xs font-semibold hover:bg-white/60">Coba lagi</button>
        </div>
      )}

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white p-4 lg:p-5">
        <div className="grid gap-4 md:grid-cols-[240px_180px_1fr]">
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Cabang tujuan
            <Select value={toBranchId} onValueChange={setToBranchId}>
              <SelectTrigger aria-label="Cabang tujuan transfer">
                <SelectValue placeholder={branches.length ? 'Pilih cabang…' : 'Tidak ada cabang lain'} />
              </SelectTrigger>
              <SelectContent>
                {branches.map((branch) => (
                  <SelectItem key={branch.id} value={branch.id}>
                    {branch.name} · {branch.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Tanggal transfer
            <input
              type="date"
              value={transferDate}
              onChange={(event) => setTransferDate(event.target.value)}
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Catatan (opsional)
            <input
              type="text"
              value={notes}
              maxLength={1000}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Misal: kiriman rutin ke cabang B"
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
        </div>
      </section>

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e6ec] p-4 lg:p-5">
          <div>
            <h2 className="m-0 text-[15px] font-semibold">Pilih batch asal</h2>
            <p className="m-0 mt-1 text-xs text-[#5a6675]">Hanya batch dengan stok tersedia di cabang ini.</p>
          </div>
          <div className="relative min-w-[220px] flex-1 max-w-[340px]">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a94a3]" aria-hidden="true" />
            <input
              type="search"
              data-scan-input="true"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari barang, SKU, atau batch…"
              className="min-h-[40px] w-full rounded-[10px] border border-[#cbd2dc] pl-9 pr-3 text-[14px] placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
            />
          </div>
        </div>

        {validationMessage && attempted && (
          <div role="alert" className="mx-4 mt-4 rounded-[10px] border border-[#e8b4ae] bg-[#fbe8e5] px-3 py-2 text-[13px] text-[#a52b22] lg:mx-5">
            {validationMessage}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr className="bg-[#f7f8fa] text-xs uppercase tracking-wider text-[#5a6675]">
                <th scope="col" className="p-4 text-left lg:px-5">Barang</th>
                <th scope="col" className="p-4 text-left lg:px-5">Batch / kedaluwarsa</th>
                <th scope="col" className="p-4 text-right lg:px-5">Stok</th>
                <th scope="col" className="p-4 text-right lg:px-5">Transfer</th>
              </tr>
            </thead>
            <tbody>
              {stockLoading && rows.length === 0 ? (
                <tr><td colSpan={4} className="p-8 text-left text-sm text-[#5a6675] sm:text-center">Memuat stok…</td></tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-8 text-left text-sm text-[#5a6675] sm:text-center">
                    {debouncedSearch.trim() ? 'Tidak ada batch yang cocok.' : 'Tidak ada batch dengan stok.'}
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const value = qty[row.batchId] ?? '';
                  const invalid = attempted && invalidKeys.includes(row.batchId);
                  const unit = row.unitCode;
                  return (
                    <tr key={row.batchId} className="border-b border-[#e2e6ec] align-top last:border-b-0">
                      <td className="p-4 lg:px-5">
                        <p className="m-0 text-[13px] font-semibold text-[#182230]">{row.productName}</p>
                        <p className="m-0 mt-0.5 text-xs text-[#5a6675]">{row.sku} · {unit}</p>
                      </td>
                      <td className="p-4 lg:px-5">
                        <p className="m-0 text-[13px] tabular-nums text-[#182230]">{row.batchNumber || 'Tanpa nomor'}</p>
                        <p className="m-0 mt-0.5 text-xs text-[#5a6675]">
                          {row.expiryDate ? `Exp ${formatDate(row.expiryDate)}` : 'Tanpa kedaluwarsa'}
                        </p>
                      </td>
                      <td className="p-4 text-right text-[13px] tabular-nums text-[#182230] lg:px-5">{row.currentQty}</td>
                      <td className="p-4 text-right lg:px-5">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={value}
                          onChange={(event) => setQty((prev) => ({ ...prev, [row.batchId]: event.target.value }))}
                          placeholder="0"
                          aria-label={`Qty transfer ${row.productName} ${row.batchNumber}`}
                          className={cn(
                            'min-h-[38px] w-[96px] rounded-[6px] border px-2 text-right text-[13px] tabular-nums placeholder:text-[#8a94a3] focus:outline-none focus:ring-2 focus:ring-[#e2f2ee]',
                            invalid
                              ? 'border-[#a52b22]'
                              : value
                                ? 'border-[#0f6d5f]'
                                : 'border-[#cbd2dc] focus:border-[#0f6d5f]',
                          )}
                        />
                      </td>
                    </tr>
                  );
                })
              )}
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

        <div className="sticky bottom-3 z-10 m-3 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#e2e6ec] bg-white/95 p-3 shadow-[0_1px_2px_rgba(16,24,40,.05),0_18px_40px_-28px_rgba(16,24,40,.35)] backdrop-blur lg:p-4">
          <p className="m-0 text-[13px] text-[#5a6675]">
            <strong className="text-[#182230] tabular-nums">{selectedRows.length}</strong> batch ·{' '}
            <strong className="text-[#182230] tabular-nums">{totalQty}</strong> unit
            {destination ? ` ke ${destination.name}` : ''}
          </p>
          <div className="flex items-center gap-2">
            <Link
              href="/inventaris"
              className="inline-flex min-h-[42px] items-center rounded-[10px] border border-[#cbd2dc] bg-white px-4 text-[13px] font-semibold text-[#475569] hover:border-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
            >
              Batal
            </Link>
            <button
              type="button"
              onClick={requestPosting}
              disabled={isPosting || !isOwner}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
            >
              {isPosting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />}
              {isPosting ? 'Menyimpan…' : 'Posting transfer'}
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white">
        <div className="border-b border-[#e2e6ec] p-4 lg:p-5">
          <h2 className="m-0 text-[15px] font-semibold">Transfer terakhir</h2>
          <p className="m-0 mt-1 text-xs text-[#5a6675]">Riwayat dokumen transfer yang menyentuh cabang ini.</p>
        </div>
        <div className="p-4 lg:p-5">
          {historyError ? (
            <p role="alert" className="m-0 rounded-[8px] border border-[#e8b4ae] bg-[#fbe8e5] px-3 py-2 text-[13px] text-[#a52b22]">
              Riwayat tidak bisa dimuat. Periksa koneksi.
            </p>
          ) : history === null ? (
            <p className="m-0 flex items-center gap-2 text-[13px] text-[#5a6675]">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat riwayat…
            </p>
          ) : history.data.length === 0 ? (
            <p className="m-0 text-[13px] text-[#5a6675]">Belum ada transfer tercatat.</p>
          ) : (
            <ul className="m-0 grid list-none gap-2 p-0">
              {history.data.map((entry) => (
                <li
                  key={entry.id}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#e2e6ec] px-3 py-2.5',
                    entry.status === 'void' && 'bg-[#f7f8fa]',
                  )}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <strong className="text-[13px] tabular-nums text-[#182230]">{entry.documentNumber}</strong>
                      <span className={cn(
                        'rounded-full px-2 py-0.5 text-[11px] font-medium',
                        entry.status === 'void' ? 'bg-[#e2e6ec] text-[#5a6675]' : 'bg-[#e3f4e9] text-[#136b3f]',
                      )}>
                        {entry.status === 'void' ? 'Dibatalkan' : 'Posted'}
                      </span>
                    </div>
                    <p className="m-0 mt-0.5 text-xs text-[#5a6675]">
                      {formatDate(entry.transferDate)} · {entry.fromName} → {entry.toName} · {entry.userName ?? 'Admin'}
                    </p>
                    {entry.status === 'void' && (
                      <p className="m-0 mt-0.5 text-xs text-[#5a6675]">
                        Dibatalkan {entry.voidedAt ? formatDate(entry.voidedAt) : ''} oleh {entry.voidedBy ?? 'Admin'}
                        {entry.voidReason ? ` · ${entry.voidReason}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs tabular-nums text-[#5a6675]">
                      {entry.direction === 'out' ? 'Keluar' : 'Masuk'} · {entry.rows} batch · {entry.totalQty} unit
                    </span>
                    {entry.status === 'posted' && isOwner && (
                      <button
                        type="button"
                        onClick={() => { setVoidTarget(entry); setVoidReason(''); setVoidError(''); }}
                        className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[8px] border border-[#e8b4ae] bg-white px-2.5 text-xs font-semibold text-[#a52b22] hover:bg-[#fbe8e5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a52b22]"
                      >
                        <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                        Batalkan
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {history && history.data.length > 0 && (
            <TablePagination
              page={history.pagination.page}
              pageSize={historyPageSize}
              total={history.pagination.total}
              totalPages={history.pagination.totalPages}
              onPageChange={(next) => void loadHistory(next, historyPageSize)}
              onPageSizeChange={(size) => {
                setHistoryPageSize(size);
                void loadHistory(1, size);
              }}
            />
          )}
        </div>
      </section>

      {/* Void confirmation */}
      <Dialog
        open={!!voidTarget}
        onOpenChange={(open) => {
          if (!open && !isVoiding) {
            setVoidTarget(null);
            setVoidError('');
          }
        }}
      >
        <DialogContent className="w-[min(520px,92vw)] max-w-none gap-0 rounded-[14px] border-[#e2e6ec] bg-white p-0 shadow-none">
          {voidTarget && (
            <>
              <div className="grid gap-3 p-5">
                <div className="flex items-center gap-2 text-[#a52b22]">
                  <TriangleAlert className="h-5 w-5" aria-hidden="true" />
                  <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Batalkan transfer?</DialogTitle>
                </div>
                <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
                  {voidTarget.rows} batch ({voidTarget.totalQty} unit) akan dikembalikan dari {voidTarget.toName} ke {voidTarget.fromName}.
                  Pembatalan ditolak bila stok tujuan sudah berkurang.
                </DialogDescription>
                <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
                  Alasan pembatalan
                  <textarea
                    value={voidReason}
                    maxLength={500}
                    onChange={(event) => setVoidReason(event.target.value)}
                    placeholder="Misal: salah pilih cabang tujuan"
                    className="min-h-[84px] rounded-[10px] border border-[#cbd2dc] px-3 py-2 text-[14px] text-[#182230] placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
                  />
                </label>
                {voidError && (
                  <p role="alert" className="m-0 rounded-[8px] border border-[#e8b4ae] bg-[#fbe8e5] px-3 py-2 text-[13px] text-[#a52b22]">
                    {voidError}
                  </p>
                )}
              </div>
              <DialogFooter className="flex-row justify-end gap-2 border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
                <button
                  type="button"
                  onClick={() => { setVoidTarget(null); setVoidError(''); }}
                  disabled={isVoiding}
                  className="min-h-[42px] rounded-[10px] border border-[#cbd2dc] bg-white px-4 text-[13px] font-semibold text-[#475569] hover:border-[#0f6d5f] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
                >
                  Tidak
                </button>
                <button
                  type="button"
                  onClick={submitVoid}
                  disabled={isVoiding}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-[10px] bg-[#a52b22] px-4 text-[13px] font-semibold text-white hover:bg-[#8b241c] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a52b22] focus-visible:ring-offset-2"
                >
                  {isVoiding && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {isVoiding ? 'Membatalkan…' : 'Batalkan transfer'}
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirm */}
      <Dialog open={confirmOpen} onOpenChange={(open) => !isPosting && setConfirmOpen(open)}>
        <DialogContent className="w-[min(460px,92vw)] max-w-none gap-0 rounded-[14px] border-[#e2e6ec] bg-white p-0 shadow-none">
          <div className="grid gap-3 p-5">
            <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Posting transfer?</DialogTitle>
            <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
              {selectedRows.length} batch ({totalQty} unit) akan keluar dari cabang ini dan masuk ke{' '}
              <strong className="text-[#182230]">{destination?.name ?? 'cabang tujuan'}</strong>.
            </DialogDescription>
            <dl className="grid grid-cols-2 gap-3 rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] p-3 text-[13px]">
              <div>
                <dt className="text-xs text-[#5a6675]">Tanggal</dt>
                <dd className="m-0 mt-1 font-semibold tabular-nums text-[#182230]">
                  {formatDate(`${transferDate}T00:00:00+07:00`)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#5a6675]">Cabang tujuan</dt>
                <dd className="m-0 mt-1 font-semibold text-[#182230]">{destination?.name ?? '—'}</dd>
              </div>
            </dl>
          </div>
          <DialogFooter className="flex-row justify-end gap-2 border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              disabled={isPosting}
              className="min-h-[42px] rounded-[10px] border border-[#cbd2dc] bg-white px-4 text-[13px] font-semibold text-[#475569] hover:border-[#0f6d5f] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
            >
              Periksa lagi
            </button>
            <button
              type="button"
              onClick={postTransfer}
              disabled={isPosting}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
            >
              {isPosting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {isPosting ? 'Menyimpan…' : 'Posting sekarang'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Success */}
      <Dialog open={!!result} onOpenChange={(open) => !open && setResult(null)}>
        <DialogContent className="w-[min(460px,92vw)] max-w-none gap-0 rounded-[14px] border-[#e2e6ec] bg-white p-0 shadow-none">
          {result && (
            <>
              <div className="grid gap-3 p-5">
                <div className="flex items-center gap-2 text-[#136b3f]">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                  <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Transfer tersimpan</DialogTitle>
                </div>
                <DialogDescription className="sr-only">Dokumen transfer berhasil diposting.</DialogDescription>
                <p className="m-0 text-[13px] text-[#5a6675]">
                  Dokumen <strong className="tabular-nums text-[#182230]">{result.documentNumber}</strong> mengirim{' '}
                  {result.rows} batch · {result.totalQty} unit ke {result.toBranch}. Stok diperbarui dari server.
                </p>
              </div>
              <DialogFooter className="flex-row justify-end border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
                <button
                  type="button"
                  onClick={() => { setResult(null); router.push('/inventaris'); }}
                  className="min-h-[42px] rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
                >
                  Selesai
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Conflict */}
      <Dialog open={conflicts !== null} onOpenChange={(open) => !open && setConflicts(null)}>
        <DialogContent className="w-[min(520px,92vw)] max-w-none gap-0 rounded-[14px] border-[#e2e6ec] bg-white p-0 shadow-none">
          <div className="grid gap-3 p-5">
            <div className="flex items-center gap-2 text-[#a52b22]">
              <TriangleAlert className="h-5 w-5" aria-hidden="true" />
              <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Stok batch tidak cukup</DialogTitle>
            </div>
            <DialogDescription className="m-0 text-[13px] text-[#5a6675]">{conflictMessage}</DialogDescription>
            {conflicts && conflicts.length > 0 && (
              <ul className="m-0 grid max-h-56 list-none gap-2 overflow-y-auto p-0">
                {conflicts.map((conflict) => (
                  <li key={conflict.batchId} className="flex items-center justify-between gap-3 rounded-[8px] border border-[#e2e6ec] bg-[#f7f8fa] px-3 py-2 text-xs">
                    <span className="min-w-0">
                      <strong className="block truncate text-[#182230]">{conflict.productName}</strong>
                      <span className="text-[#5a6675]">{conflict.batchNumber ?? 'tanpa nomor'}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-[#5a6675]">
                      minta {conflict.requestedQty} · tersedia {conflict.availableQty}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <DialogFooter className="flex-row justify-end border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
            <button
              type="button"
              onClick={() => { setConflicts(null); setQty({}); setKnownRows({}); void refetchStock(); void loadHistory(); }}
              className="min-h-[42px] rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
            >
              Muat ulang data
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
