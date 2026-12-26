'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft, Ban, CheckCircle2, ClipboardList, Loader2, Plus, RotateCcw, Trash2, TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';

import { useInventoryProducts } from '@/features/inventory/hooks/useInventoryProducts';
import { useKeyboardScanner } from '@/features/pos/hardware/useKeyboardScanner';
import { resolveBarcode } from '@/features/pos/barcodeResolver';
import { apiFetch, decodeSessionRole } from '@/core/auth/client';
import { ITEM_TYPE } from '@/shared/constants/itemType';
import { cn, formatDate, formatIDR } from '@/shared/utils';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle,
} from '@/shared/components/ui/dialog';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';

interface OpeningRow {
  key: string;
  productId: string;
  qty: string;
  unitCost: string;
  batchNumber: string;
  expiryDate: string;
  note: string;
}

interface HistoryEntry {
  id: string;
  documentNumber: string;
  stockDate: string;
  userName: string | null;
  notes: string | null;
  status: string;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  rows: number;
  totalQty: number;
  totalCost: number;
}

const todayInput = (): string => {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

let seq = 0;
const newRow = (): OpeningRow => ({
  key: `row-${++seq}`,
  productId: '',
  qty: '',
  unitCost: '',
  batchNumber: '',
  expiryDate: '',
  note: '',
});

export default function SaldoAwalPage() {
  const router = useRouter();
  const { products, units, unitConversions, error: stockError, refetch: refetchStock } = useInventoryProducts();

  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    const role = decodeSessionRole();
    if (role === 'admin' || role === 'owner') setIsAdmin(true);
    else router.replace('/inventaris');
  }, [router]);

  const [stockDate, setStockDate] = useState(todayInput);
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<OpeningRow[]>([newRow()]);
  const [attempted, setAttempted] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const requestIdRef = useRef(crypto.randomUUID());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState<{ documentNumber: string; totalQty: number; totalCost: number; rows: number } | null>(null);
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

  const stockProducts = useMemo(
    () => products.filter((product) => product.itemType !== ITEM_TYPE.SRV && product.itemType !== ITEM_TYPE.NON_INV),
    [products],
  );
  const productById = useMemo(
    () => new Map(stockProducts.map((product) => [product.id, product])),
    [stockProducts],
  );
  const unitCodeByProduct = useMemo(() => {
    const codeById = new Map(units.map((unit) => [unit.id, unit.code]));
    return new Map(stockProducts.map((product) => [product.id, product.baseUnitId ? codeById.get(product.baseUnitId) : undefined]));
  }, [units, stockProducts]);

  useKeyboardScanner((rawCode) => {
    const match = resolveBarcode(rawCode, stockProducts, unitConversions);
    if (!match) {
      toast.error('Barcode tidak ditemukan.');
      return;
    }
    setRows((prev) => {
      const emptyIndex = prev.findIndex((row) => !row.productId);
      if (emptyIndex >= 0) {
        return prev.map((row, index) =>
          index === emptyIndex ? { ...row, productId: match.product.id } : row,
        );
      }
      return [...prev, { ...newRow(), productId: match.product.id }];
    });
    toast.success(`${match.product.name} ditambahkan ke baris saldo awal.`);
  }, { captureInputs: true, minLength: 4 });

  const loadHistory = useCallback(async (targetPage = 1, targetSize = historyPageSize) => {
    setHistoryError(false);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(targetSize),
      });
      const res = await apiFetch(`/api/inventory/opening?${params.toString()}`);
      if (!res.ok) throw new Error('failed');
      setHistory(await res.json());
    } catch {
      setHistoryError(true);
    }
  }, [historyPageSize]);

  useEffect(() => {
    if (isAdmin) void loadHistory();
  }, [isAdmin, loadHistory]);

  const updateRow = (key: string, patch: Partial<OpeningRow>) => {
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const filledRows = rows.filter((row) => row.productId || row.qty || row.unitCost);

  const rowErrors = new Map<string, string>();
  for (const row of filledRows) {
    const product = productById.get(row.productId);
    if (!product) {
      rowErrors.set(row.key, 'Pilih produk.');
      continue;
    }
    if (!/^\d+$/.test(row.qty.trim()) || Number(row.qty) < 1) {
      rowErrors.set(row.key, 'Qty minimal 1.');
      continue;
    }
    if (!/^\d+(\.\d+)?$/.test(row.unitCost.trim())) {
      rowErrors.set(row.key, 'HPP harus angka 0 atau lebih.');
      continue;
    }
    if (product.trackExpiry && (!row.batchNumber.trim() || !row.expiryDate)) {
      rowErrors.set(row.key, 'Batch dan kedaluwarsa wajib untuk produk ini.');
    }
  }

  const totalQty = filledRows.reduce((sum, row) => sum + (Number(row.qty) || 0), 0);
  const totalCost = filledRows.reduce(
    (sum, row) => sum + (Number(row.qty) || 0) * (Number(row.unitCost) || 0),
    0,
  );

  const validationMessage = (() => {
    if (!stockDate) return 'Tanggal saldo awal wajib diisi.';
    if (filledRows.length === 0) return 'Isi minimal satu baris.';
    if (rowErrors.size > 0) return 'Periksa baris yang ditandai.';
    return '';
  })();

  const requestPosting = () => {
    setAttempted(true);
    if (validationMessage) return;
    setConfirmOpen(true);
  };

  const postOpening = async () => {
    setIsPosting(true);
    try {
      const res = await apiFetch('/api/inventory/opening', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: requestIdRef.current,
          stockDate,
          notes: notes.trim() || undefined,
          rows: filledRows.map((row) => ({
            productId: row.productId,
            qty: Number(row.qty),
            unitCost: Number(row.unitCost),
            ...(row.batchNumber.trim() ? { batchNumber: row.batchNumber.trim() } : {}),
            ...(row.expiryDate ? { expiryDate: row.expiryDate } : {}),
            ...(row.note.trim() ? { note: row.note.trim() } : {}),
          })),
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Gagal menyimpan saldo awal');
      }
      const data = (await res.json()) as {
        documentNumber: string;
        totalQty: number;
        totalCost: number;
        rows: number;
      };
      setResult(data);
      setConfirmOpen(false);
      setRows([newRow()]);
      setNotes('');
      setAttempted(false);
      requestIdRef.current = crypto.randomUUID();
      toast.success(`Saldo awal ${data.documentNumber} tersimpan.`);
      await refetchStock();
      void loadHistory();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan saldo awal');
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
      const res = await apiFetch(`/api/inventory/opening/${voidTarget.id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Gagal membatalkan saldo awal');
      }
      toast.success(`Saldo awal ${voidTarget.documentNumber} dibatalkan.`);
      setVoidTarget(null);
      setVoidReason('');
      setHistory(null);
      await loadHistory();
      await refetchStock();
    } catch (error) {
      setVoidError(error instanceof Error ? error.message : 'Gagal membatalkan saldo awal');
    } finally {
      setIsVoiding(false);
    }
  };

  if (!isAdmin) return null;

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
          <h2 className="m-0 mt-2 text-[15px] font-semibold text-[#182230]">Saldo awal item</h2>
          <p className="m-0 mt-1 text-[13px] text-[#5a6675]">
            Masukkan stok awal tanpa dokumen pembelian. Setiap baris membuat batch dan tercatat di kartu stok.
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

      {stockError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-[14px] border border-[#e8b4ae] bg-[#fbe8e5] px-4 py-3 text-[13px] text-[#a52b22]">
          <span>{stockError}</span>
          <button type="button" onClick={() => void refetchStock()} className="rounded-[8px] border border-[#a52b22] px-3 py-1.5 text-xs font-semibold hover:bg-white/60">Coba lagi</button>
        </div>
      )}

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white p-4 lg:p-5">
        <div className="grid gap-4 md:grid-cols-[180px_1fr]">
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Tanggal saldo awal
            <input
              type="date"
              value={stockDate}
              onChange={(event) => setStockDate(event.target.value)}
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Catatan dokumen (opsional)
            <input
              type="text"
              value={notes}
              maxLength={1000}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Misal: stok awal migrasi dari sistem lama"
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
        </div>
      </section>

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e6ec] p-4 lg:p-5">
          <div>
            <h2 className="m-0 text-[15px] font-semibold">Baris saldo awal</h2>
            <p className="m-0 mt-1 text-xs text-[#5a6675]">
              Produk bertanda lacak expiry wajib mengisi nomor batch dan tanggal kedaluwarsa.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRows((prev) => [...prev, newRow()])}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border border-[#cbd2dc] bg-white px-3 text-xs font-semibold text-[#0f6d5f] hover:border-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tambah baris
          </button>
        </div>

        {validationMessage && attempted && (
          <div role="alert" className="mx-4 mt-4 rounded-[10px] border border-[#e8b4ae] bg-[#fbe8e5] px-3 py-2 text-[13px] text-[#a52b22] lg:mx-5">
            {validationMessage}
          </div>
        )}

        <div className="grid gap-3 p-4 lg:p-5">
          {rows.map((row, index) => {
            const product = productById.get(row.productId);
            const error = attempted ? rowErrors.get(row.key) : undefined;
            const unit = product ? (unitCodeByProduct.get(product.id) ?? 'unit') : 'unit';
            return (
              <div key={row.key} className={cn(
                'grid gap-3 rounded-[10px] border p-3 xl:grid-cols-[minmax(220px,1.5fr)_100px_130px_140px_150px_minmax(140px,1fr)_36px]',
                error ? 'border-[#e8b4ae] bg-[#fffafa]' : 'border-[#e2e6ec] bg-[#fbfcfd]',
              )}>
                <label className="grid min-w-0 gap-1 text-xs font-medium text-[#5a6675]">
                  Produk
                  <AsyncSearchableSelect<{ id: string; name: string; sku: string }>
                    endpoint="/api/products"
                    extraQuery="stockOnly=1"
                    value={row.productId}
                    onValueChange={(value) => updateRow(row.key, { productId: value })}
                    selectedOption={
                      product
                        ? { value: product.id, label: `${product.name} · ${product.sku}` }
                        : null
                    }
                    mapOption={(p) => ({ value: p.id, label: `${p.name} · ${p.sku}` })}
                    placeholder={`Baris ${index + 1}: pilih produk…`}
                    searchPlaceholder="Cari nama atau SKU…"
                    emptyMessage="Produk tidak ditemukan."
                    ariaLabel={`Produk baris ${index + 1}`}
                  />
                </label>
                <label className="grid min-w-0 gap-1 text-xs font-medium text-[#5a6675]">
                  Qty
                  <input
                    type="text"
                    inputMode="numeric"
                    value={row.qty}
                    onChange={(event) => updateRow(row.key, { qty: event.target.value })}
                    placeholder="0"
                    aria-label={`Qty saldo awal baris ${index + 1}`}
                    className="min-h-[38px] w-full min-w-0 rounded-[6px] border border-[#cbd2dc] px-2 text-right text-[13px] tabular-nums placeholder:text-[#8a94a3] focus:border-[#0f6d5f] focus:outline-none"
                  />
                </label>
                <label className="grid min-w-0 gap-1 text-xs font-medium text-[#5a6675]">
                  HPP / {unit}
                  <input
                    type="text"
                    inputMode="decimal"
                    value={row.unitCost}
                    onChange={(event) => updateRow(row.key, { unitCost: event.target.value })}
                    placeholder="0"
                    aria-label={`HPP saldo awal baris ${index + 1}`}
                    className="min-h-[38px] w-full min-w-0 rounded-[6px] border border-[#cbd2dc] px-2 text-right text-[13px] tabular-nums placeholder:text-[#8a94a3] focus:border-[#0f6d5f] focus:outline-none"
                  />
                </label>
                <label className="grid min-w-0 gap-1 text-xs font-medium text-[#5a6675]">
                  Nomor batch
                  <input
                    type="text"
                    value={row.batchNumber}
                    maxLength={100}
                    onChange={(event) => updateRow(row.key, { batchNumber: event.target.value })}
                    placeholder={product?.trackExpiry ? 'Wajib' : 'Opsional'}
                    aria-label={`Nomor batch baris ${index + 1}`}
                    className="min-h-[38px] w-full min-w-0 rounded-[6px] border border-[#cbd2dc] px-2 text-[13px] placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
                  />
                </label>
                <label className="grid min-w-0 gap-1 text-xs font-medium text-[#5a6675]">
                  Kedaluwarsa
                  <input
                    type="date"
                    value={row.expiryDate}
                    onChange={(event) => updateRow(row.key, { expiryDate: event.target.value })}
                    aria-label={`Kedaluwarsa baris ${index + 1}`}
                    className="min-h-[38px] w-full min-w-0 rounded-[6px] border border-[#cbd2dc] px-2 text-[13px] tabular-nums focus:border-[#0f6d5f] focus:outline-none"
                  />
                </label>
                <label className="grid min-w-0 gap-1 text-xs font-medium text-[#5a6675]">
                  Catatan
                  <input
                    type="text"
                    value={row.note}
                    maxLength={500}
                    onChange={(event) => updateRow(row.key, { note: event.target.value })}
                    placeholder="Opsional"
                    aria-label={`Catatan baris ${index + 1}`}
                    className="min-h-[38px] w-full min-w-0 rounded-[6px] border border-[#cbd2dc] px-2 text-[13px] placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setRows((prev) => prev.length === 1 ? [newRow()] : prev.filter((item) => item.key !== row.key))}
                  aria-label={`Hapus baris ${index + 1}`}
                  className="mt-5 flex h-[38px] w-9 items-center justify-center rounded-[6px] border border-[#e2e6ec] text-[#a52b22] hover:bg-[#fbe8e5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a52b22]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
                {error && (
                  <p role="alert" className="m-0 text-xs text-[#a52b22] xl:col-span-7">{error}</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="sticky bottom-3 z-10 m-3 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#e2e6ec] bg-white/95 p-3 shadow-[0_1px_2px_rgba(16,24,40,.05),0_18px_40px_-28px_rgba(16,24,40,.35)] backdrop-blur lg:p-4">
          <p className="m-0 text-[13px] text-[#5a6675]">
            <strong className="text-[#182230] tabular-nums">{filledRows.length}</strong> baris ·{' '}
            <strong className="text-[#182230] tabular-nums">{totalQty}</strong> unit · nilai{' '}
            <strong className="text-[#182230] tabular-nums">{formatIDR(totalCost)}</strong>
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
              disabled={isPosting}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
            >
              {isPosting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ClipboardList className="h-4 w-4" aria-hidden="true" />}
              {isPosting ? 'Menyimpan…' : 'Posting saldo awal'}
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white">
        <div className="border-b border-[#e2e6ec] p-4 lg:p-5">
          <h2 className="m-0 text-[15px] font-semibold">Saldo awal terakhir</h2>
          <p className="m-0 mt-1 text-xs text-[#5a6675]">Riwayat dokumen saldo awal di cabang ini.</p>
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
            <p className="m-0 text-[13px] text-[#5a6675]">Belum ada saldo awal tercatat.</p>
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
                      {formatDate(entry.stockDate)} · {entry.userName ?? 'Admin'}
                      {entry.notes ? ` · ${entry.notes}` : ''}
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
                      {entry.rows} baris · {entry.totalQty} unit · {formatIDR(entry.totalCost)}
                    </span>
                    {entry.status === 'posted' && (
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
                  <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Batalkan saldo awal?</DialogTitle>
                </div>
                <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
                  {voidTarget.rows} baris ({voidTarget.totalQty} unit) akan dihapus dari stok. Pembatalan hanya bisa
                  jika batch belum dipakai penjualan atau dokumen lain.
                </DialogDescription>
                <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
                  Alasan pembatalan
                  <textarea
                    value={voidReason}
                    maxLength={500}
                    onChange={(event) => setVoidReason(event.target.value)}
                    placeholder="Misal: qty saldo awal salah"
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
                  {isVoiding ? 'Membatalkan…' : 'Batalkan saldo awal'}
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
            <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Posting saldo awal?</DialogTitle>
            <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
              {filledRows.length} baris ({totalQty} unit) akan membuat batch baru dan menambah stok.
            </DialogDescription>
            <dl className="grid grid-cols-2 gap-3 rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] p-3 text-[13px]">
              <div>
                <dt className="text-xs text-[#5a6675]">Tanggal</dt>
                <dd className="m-0 mt-1 font-semibold tabular-nums text-[#182230]">{formatDate(`${stockDate}T00:00:00+07:00`)}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#5a6675]">Nilai</dt>
                <dd className="m-0 mt-1 font-semibold tabular-nums text-[#182230]">{formatIDR(totalCost)}</dd>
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
              onClick={postOpening}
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
                  <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Saldo awal tersimpan</DialogTitle>
                </div>
                <DialogDescription className="sr-only">Dokumen saldo awal berhasil diposting.</DialogDescription>
                <p className="m-0 text-[13px] text-[#5a6675]">
                  Dokumen <strong className="tabular-nums text-[#182230]">{result.documentNumber}</strong> mencatat{' '}
                  {result.rows} baris · {result.totalQty} unit · {formatIDR(result.totalCost)}. Stok diperbarui dari server.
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

      {/* Row errors render inline; no extra dialog needed. */}
    </div>
  );
}
