'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft, Ban, CheckCircle2, Download, History, Loader2, PackageSearch, Printer,
  RotateCcw, ScanBarcode, Search, TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';

import Product from '@/core/db/models/Product';
import InventoryBatch from '@/core/db/models/InventoryBatch';
import { useInventoryBatches, usePosMasterData, useProducts } from '@/core/db/hooks';
import { useCategories } from '@/features/categories/hooks/useCategories';
import { useSyncContext } from '@/core/sync/SyncContext';
import { apiFetch, decodeSessionRole } from '@/core/auth/client';
import { useOnlineStatus } from '@/shared/hooks';
import { ITEM_TYPE } from '@/shared/constants/itemType';
import { cn, formatDate } from '@/shared/utils';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle,
} from '@/shared/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/shared/components/ui/select';
import {
  OPNAME_REASONS, OPNAME_REASON_LABELS,
} from '@/features/inventory/opname';
import { buildOpnameCsv, buildOpnameSheetHtml } from '@/features/inventory/opnameSheet';
import { scanFeedback } from '@/features/pos/hardware/feedback';

interface CountRow {
  key: string;
  productId: string;
  productName: string;
  sku: string;
  unitId: string | null;
  categoryId: string | null;
  rack: string | null;
  batchId: string | null;
  batchNumber: string;
  expiryDate: Date | null;
  systemQty: number;
  isBlocked: boolean;
}

interface CountEntry {
  physical: string;
  reason: string;
  note: string;
  batchNumber: string;
  expiryDate: string;
}

type RowFilter = 'all' | 'uncounted' | 'variance';

interface Conflict {
  batchId: string;
  productName: string;
  sku: string;
  batchNumber: string | null;
  expectedQty: number;
  actualQty: number;
}

interface HistoryEntry {
  id: string;
  documentNumber: string;
  countedAt: string;
  userName: string | null;
  notes: string | null;
  status: string;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  countedRows: number;
  adjustedRows: number;
  totalDelta: number;
}

interface OpnameDetailItem {
  id: string;
  productName: string;
  sku: string;
  batchNumber: string | null;
  expiryDate: string | null;
  systemQty: number;
  physicalQty: number;
  delta: number;
  reason: string | null;
  note: string | null;
}

interface OpnameDetail {
  id: string;
  documentNumber: string;
  countedAt: string;
  userName: string | null;
  notes: string | null;
  status: string;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  items: OpnameDetailItem[];
}

interface VoidConflict {
  productName: string;
  batchNumber: string | null;
  expectedQty: number;
  actualQty: number;
}

const EMPTY_ENTRY: CountEntry = {
  physical: '',
  reason: '',
  note: '',
  batchNumber: '',
  expiryDate: '',
};

const toDateInput = (date: Date | null): string => {
  if (!date) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const todayInput = (): string => toDateInput(new Date());

const readCount = (entry?: CountEntry): number | null => {
  if (!entry || entry.physical.trim() === '') return null;
  if (!/^\d+$/.test(entry.physical.trim())) return null;
  return Number(entry.physical);
};

function buildRows(
  products: Product[],
  batches: InventoryBatch[],
): CountRow[] {
  const rows: CountRow[] = [];

  for (const product of products) {
    if (product.itemType === ITEM_TYPE.SRV || product.itemType === ITEM_TYPE.NON_INV) continue;

    const productBatches = batches.filter(
      (batch) => batch.productId === product.id && !batch.hasAnomalyFlag,
    );

    if (productBatches.length === 0) {
      rows.push({
        key: `new:${product.id}`,
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        unitId: product.baseUnitId,
        categoryId: product.categoryId ?? null,
        rack: product.rack ?? null,
        batchId: null,
        batchNumber: '',
        expiryDate: null,
        systemQty: 0,
        isBlocked: false,
      });
      continue;
    }

    for (const batch of productBatches) {
      rows.push({
        key: `batch:${batch.id}`,
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        unitId: product.baseUnitId,
        categoryId: product.categoryId ?? null,
        rack: product.rack ?? null,
        batchId: batch.id,
        batchNumber: batch.batchNumber ?? '',
        expiryDate: batch.expiryDate ? new Date(batch.expiryDate) : null,
        systemQty: batch.currentQty,
        isBlocked: batch.isBlocked,
      });
    }
  }

  return rows.sort((a, b) => {
    const byName = a.productName.localeCompare(b.productName, 'id');
    if (byName !== 0) return byName;
    const byBatch = a.batchNumber.localeCompare(b.batchNumber, 'id');
    if (a.expiryDate && b.expiryDate) return a.expiryDate.getTime() - b.expiryDate.getTime() || byBatch;
    if (a.expiryDate) return -1;
    if (b.expiryDate) return 1;
    return byBatch;
  });
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'danger' | 'success' }) {
  return (
    <div className="px-4 py-3 border-[#e2e6ec] sm:border-l first:border-l-0">
      <dt className="text-xs text-[#5a6675]">{label}</dt>
      <dd
        className={cn(
          'm-0 mt-1 text-[15px] font-semibold tabular-nums',
          tone === 'danger' && 'text-[#a52b22]',
          tone === 'success' && 'text-[#136b3f]',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

export default function StokOpnamePage() {
  const router = useRouter();
  const { triggerSync, pendingCount, isSyncing } = useSyncContext();
  const { products, isLoading: productsLoading } = useProducts();
  const { batches, isLoading: batchesLoading } = useInventoryBatches();
  const { units, unitConversions } = usePosMasterData();
  const { categories } = useCategories();
  const isOnline = useOnlineStatus();

  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    const role = decodeSessionRole();
    if (role === 'admin' || role === 'owner') setIsAdmin(true);
    else router.replace('/inventaris');
  }, [router]);

  const [rows, setRows] = useState<CountRow[]>([]);
  const [counts, setCounts] = useState<Record<string, CountEntry>>({});
  const [countedDate, setCountedDate] = useState(todayInput);
  const [sessionNote, setSessionNote] = useState('');
  const [search, setSearch] = useState('');
  const [scanBarcode, setScanBarcode] = useState('');
  const [filter, setFilter] = useState<RowFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [rackFilter, setRackFilter] = useState('all');
  const [attempted, setAttempted] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [result, setResult] = useState<{ documentNumber: string; adjusted: number; totalDelta: number } | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [conflictMessage, setConflictMessage] = useState('');

  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [detail, setDetail] = useState<OpnameDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [voidTarget, setVoidTarget] = useState<OpnameDetail | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);
  const [voidConflicts, setVoidConflicts] = useState<VoidConflict[] | null>(null);
  const [voidError, setVoidError] = useState('');

  const snapshotTaken = useRef(false);
  const requestIdRef = useRef(crypto.randomUUID());
  // The success dialog rebuilds the snapshot after a sync; read the latest
  // WatermelonDB rows through a ref instead of the closure captured at click.
  const liveData = useRef({ products, batches });
  liveData.current = { products, batches };

  const unitCodeByProduct = useMemo(() => {
    const codeById = new Map(units.map((unit) => [unit.id, unit.code]));
    return new Map(
      products.map((product) => [product.id, product.baseUnitId ? codeById.get(product.baseUnitId) : undefined]),
    );
  }, [units, products]);

  const handleOpnameScan = (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    const lower = code.toLowerCase();
    const direct = products.find(
      (product) => product.sku.toLowerCase() === lower || (product.baseBarcode ?? '') === code,
    );
    const conversion = direct ? undefined : unitConversions.find((c) => c.barcode === code);
    const product = direct ?? (conversion ? products.find((p) => p.id === conversion.productId) : undefined);
    if (product) {
      setSearch(product.sku);
      setScanBarcode('');
      scanFeedback(true);
      toast.success(`${product.name} ditampilkan.`);
    } else {
      scanFeedback(false);
      toast.error('Barcode tidak ditemukan.');
    }
  };

  const categoryNameById = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name])),
    [categories],
  );
  const categoryOptions = useMemo(
    () => categories.filter((category) => rows.some((row) => row.categoryId === category.id)),
    [categories, rows],
  );
  const rackOptions = useMemo(
    () => Array.from(new Set(rows.map((row) => row.rack).filter((rack): rack is string => !!rack))).sort((a, b) => a.localeCompare(b, 'id')),
    [rows],
  );

  const takeSnapshot = useCallback(() => {
    setRows(buildRows(liveData.current.products, liveData.current.batches));
    setCounts({});
    setAttempted(false);
    snapshotTaken.current = true;
  }, []);

  useEffect(() => {
    if (productsLoading || batchesLoading) return;
    // Let the first products pulled after login arrive: an empty snapshot is
    // retaken as soon as the local collection has rows.
    if (snapshotTaken.current && rows.length > 0) return;
    snapshotTaken.current = true;
    setRows(buildRows(products, batches));
  }, [products, batches, productsLoading, batchesLoading, rows.length]);

  const updateEntry = (key: string, patch: Partial<CountEntry>) => {
    setCounts((prev) => ({
      ...prev,
      [key]: { ...EMPTY_ENTRY, ...prev[key], ...patch },
    }));
  };

  const countedRows = useMemo(
    () => rows.filter((row) => readCount(counts[row.key]) !== null),
    [rows, counts],
  );

  const varianceRows = useMemo(
    () =>
      countedRows.filter((row) => {
        const physical = readCount(counts[row.key])!;
        return physical !== row.systemQty;
      }),
    [countedRows, counts],
  );

  const missingReasonKeys = useMemo(
    () =>
      varianceRows
        .filter((row) => !counts[row.key]?.reason)
        .map((row) => row.key),
    [varianceRows, counts],
  );

  const invalidKeys = useMemo(
    () =>
      rows
        .filter((row) => {
          const raw = counts[row.key]?.physical;
          return raw !== undefined && raw.trim() !== '' && readCount(counts[row.key]) === null;
        })
        .map((row) => row.key),
    [rows, counts],
  );

  const totalDelta = varianceRows.reduce((sum, row) => {
    const physical = readCount(counts[row.key])!;
    return sum + (physical - row.systemQty);
  }, 0);

  const filteredRows = rows.filter((row) => {
    const entry = counts[row.key];
    const physical = readCount(entry);
    if (filter === 'uncounted' && physical !== null) return false;
    if (filter === 'variance' && (physical === null || physical === row.systemQty)) return false;
    if (categoryFilter !== 'all' && row.categoryId !== categoryFilter) return false;
    if (rackFilter !== 'all' && (row.rack ?? '') !== rackFilter) return false;
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return (
      row.productName.toLowerCase().includes(term) ||
      row.sku.toLowerCase().includes(term) ||
      row.batchNumber.toLowerCase().includes(term)
    );
  });

  const countedNewBatches = countedRows.filter(
    (row) => row.batchId === null && (readCount(counts[row.key]) ?? 0) > 0,
  );

  const loadHistory = useCallback(async () => {
    setHistoryError(false);
    try {
      const res = await apiFetch('/api/inventory/opname');
      if (!res.ok) throw new Error('failed');
      setHistory(await res.json());
    } catch {
      setHistory(null);
      setHistoryError(true);
    }
  }, []);

  const openHistory = () => {
    setHistoryOpen(true);
    setHistoryError(false);
    if (history === null) void loadHistory();
  };

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    try {
      const res = await apiFetch(`/api/inventory/opname/${id}`);
      if (!res.ok) throw new Error('failed');
      const data = (await res.json()) as OpnameDetail;
      setHistoryOpen(false);
      setDetail(data);
    } catch {
      toast.error('Detail opname tidak bisa dimuat.');
    } finally {
      setDetailLoading(false);
    }
  };

  const startVoid = () => {
    if (!detail) return;
    setVoidTarget(detail);
    setDetail(null);
    setVoidReason('');
    setVoidError('');
    setVoidConflicts(null);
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
      const res = await apiFetch(`/api/inventory/opname/${voidTarget.id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      if (res.status === 409) {
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          conflicts?: VoidConflict[];
        };
        setVoidError(data.error ?? 'Dokumen tidak bisa dibatalkan.');
        setVoidConflicts(data.conflicts ?? []);
        return;
      }
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Gagal membatalkan opname');
      }
      toast.success(`Opname ${voidTarget.documentNumber} dibatalkan.`);
      setVoidTarget(null);
      setVoidConflicts(null);
      setHistory(null);
      await loadHistory();
      setHistoryOpen(true);
      void triggerSync();
    } catch (error) {
      setVoidError(error instanceof Error ? error.message : 'Gagal membatalkan opname');
    } finally {
      setIsVoiding(false);
    }
  };

  const printSheet = () => {
    const html = buildOpnameSheetHtml({
      date: countedDate,
      rows: filteredRows.map((row) => ({
        productName: row.productName,
        sku: row.sku,
        category: row.categoryId ? (categoryNameById.get(row.categoryId) ?? null) : null,
        rack: row.rack,
        batchNumber: row.batchNumber,
        expiryDate: row.expiryDate,
        systemQty: row.systemQty,
      })),
    });
    const win = window.open('', '_blank', 'width=920,height=720');
    if (!win) {
      toast.error('Popup diblokir. Izinkan popup untuk mencetak lembar hitung.');
      return;
    }
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
  };

  const exportCsv = () => {
    const csv = buildOpnameCsv(
      filteredRows.map((row) => ({
        productName: row.productName,
        sku: row.sku,
        category: row.categoryId ? (categoryNameById.get(row.categoryId) ?? null) : null,
        rack: row.rack,
        batchNumber: row.batchNumber,
        expiryDate: row.expiryDate,
        systemQty: row.systemQty,
      })),
    );
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `opname-${countedDate || 'draft'}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const validationMessage = (() => {
    if (!countedDate) return 'Tanggal hitung wajib diisi.';
    if (invalidKeys.length > 0) return 'Ada jumlah fisik yang bukan bilangan bulat.';
    if (countedRows.length === 0) return 'Isi jumlah fisik minimal satu batch.';
    if (missingReasonKeys.length > 0) return 'Pilih alasan untuk setiap baris yang berselisih.';
    if (!isOnline) return 'Stok opname membutuhkan koneksi internet.';
    if (pendingCount > 0) return 'Sinkronkan transaksi tertunda dulu sebelum posting opname.';
    if (isSyncing) return 'Sinkronisasi sedang berjalan. Coba lagi sebentar.';
    return '';
  })();

  const requestPosting = () => {
    // Offline sales are deducted by the server at sync time, not locally. A
    // count posted before that sync would be deducted twice.
    if (!isOnline) {
      toast.error('Stok opname membutuhkan koneksi internet.');
      return;
    }
    if (pendingCount > 0) {
      toast.error('Sinkronkan transaksi tertunda dulu sebelum posting opname.');
      return;
    }
    if (isSyncing) {
      toast.error('Sinkronisasi sedang berjalan. Coba lagi sebentar.');
      return;
    }
    setAttempted(true);
    if (validationMessage) return;
    setConfirmOpen(true);
  };

  const postOpname = async () => {
    if (!isOnline || pendingCount > 0 || isSyncing) {
      setConfirmOpen(false);
      toast.error('Transaksi belum tersinkron. Sinkronkan dulu sebelum posting.');
      return;
    }
    setIsPosting(true);
    try {
      const res = await apiFetch('/api/inventory/opname', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: requestIdRef.current,
          countedDate,
          notes: sessionNote.trim() || undefined,
          rows: countedRows.map((row) => {
            const entry = counts[row.key];
            const physical = readCount(entry)!;
            return {
              productId: row.productId,
              batchId: row.batchId,
              systemQty: row.systemQty,
              physicalQty: physical,
              ...(physical !== row.systemQty && entry.reason ? { reason: entry.reason } : {}),
              ...(entry.note.trim() ? { note: entry.note.trim() } : {}),
              ...(row.batchId === null
                ? {
                    ...(entry.batchNumber.trim() ? { batchNumber: entry.batchNumber.trim() } : {}),
                    ...(entry.expiryDate ? { expiryDate: entry.expiryDate } : {}),
                  }
                : {}),
            };
          }),
        }),
      });

      if (res.status === 409) {
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          conflicts?: Conflict[];
        };
        setConflictMessage(data.error ?? 'Stok berubah sejak dihitung.');
        setConflicts(data.conflicts ?? []);
        setConfirmOpen(false);
        return;
      }

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Gagal menyimpan opname');
      }

      const data = (await res.json()) as {
        documentNumber: string;
        adjusted: number;
        totalDelta: number;
      };
      setResult(data);
      setConfirmOpen(false);
      setHistory(null);
      requestIdRef.current = crypto.randomUUID();
      toast.success(`Opname ${data.documentNumber} tersimpan.`);
      void triggerSync();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan opname');
    } finally {
      setIsPosting(false);
    }
  };

  if (!isAdmin) return null;

  return (
    <div className="grid gap-6">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/inventaris"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#5a6675] hover:text-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] rounded-[6px]"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Inventaris
          </Link>
          <h2 className="m-0 mt-2 text-[15px] font-semibold text-[#182230]">Hitung fisik per batch</h2>
          <p className="m-0 mt-1 text-[13px] text-[#5a6675]">
            Cocokkan stok sistem dengan rak. Hanya batch yang Anda isi yang disimpan sebagai dokumen opname.
            Untuk barang rusak, hilang, atau retur supplier, gunakan <Link href="/inventaris/barang-keluar" className="font-medium text-[#0f6d5f] hover:underline">Barang Keluar</Link>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={filteredRows.length === 0}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-[10px] border border-[#cbd2dc] bg-white px-3 text-[13px] font-medium text-[#475569] hover:border-[#0f6d5f] disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Ekspor CSV
          </button>
          <button
            type="button"
            onClick={printSheet}
            disabled={filteredRows.length === 0}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-[10px] border border-[#cbd2dc] bg-white px-3 text-[13px] font-medium text-[#475569] hover:border-[#0f6d5f] disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            Cetak lembar
          </button>
          <button
            type="button"
            onClick={openHistory}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-[10px] border border-[#cbd2dc] bg-white px-3 text-[13px] font-medium text-[#475569] hover:border-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
          >
            <History className="w-4 h-4" aria-hidden="true" />
            Riwayat
          </button>
          <button
            type="button"
            onClick={takeSnapshot}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-[10px] border border-[#cbd2dc] bg-white px-3 text-[13px] font-medium text-[#475569] hover:border-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            Muat ulang
          </button>
        </div>
      </section>

      {(!isOnline || pendingCount > 0 || isSyncing) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#f0d9b3] bg-[#fdf0da] px-4 py-3 text-[13px] text-[#8a5300]"
        >
          <span>
            {!isOnline
              ? 'Anda sedang offline. Stok opname membutuhkan koneksi ke server untuk menyimpan dokumen.'
              : pendingCount > 0
                ? `${pendingCount} transaksi belum tersinkron. Sinkronkan dulu agar stok sistem tidak bergeser, lalu klik Muat ulang.`
                : 'Sinkronisasi sedang berjalan. Tunggu sebentar sebelum menghitung.'}
          </span>
          {isOnline && pendingCount > 0 && (
            <button
              type="button"
              onClick={() => void triggerSync()}
              className="rounded-[8px] border border-[#8a5300] px-3 py-1.5 text-xs font-semibold hover:bg-white/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8a5300]"
            >
              Sinkronkan sekarang
            </button>
          )}
        </div>
      )}

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white p-4 lg:p-5">
        <div className="grid gap-4 md:grid-cols-[220px_1fr]">
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Tanggal hitung
            <input
              type="date"
              value={countedDate}
              onChange={(event) => setCountedDate(event.target.value)}
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Catatan sesi (opsional)
            <input
              type="text"
              value={sessionNote}
              maxLength={1000}
              onChange={(event) => setSessionNote(event.target.value)}
              placeholder="Misal: opname rak depan sebelum tutup toko"
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
        </div>
      </section>

      {countedNewBatches.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#e8eef7] bg-[#e8eef7] px-4 py-3 text-[13px] text-[#12507f]">
          <span>
            {countedNewBatches.length} baris batch baru akan menambah stok. Untuk penerimaan barang, catat lewat Barang Masuk.
          </span>
          <Link
            href="/barang-masuk"
            className="rounded-[8px] border border-[#12507f] px-3 py-1.5 text-xs font-semibold hover:bg-white/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#12507f]"
          >
            Buka Barang Masuk
          </Link>
        </div>
      )}

      <dl className="grid grid-cols-2 rounded-[14px] border border-[#e2e6ec] bg-white sm:grid-cols-4">
        <Stat label="Batch dihitung" value={`${countedRows.length} / ${rows.length}`} />
        <Stat label="Batch berselisih" value={String(varianceRows.length)} tone={varianceRows.length > 0 ? 'danger' : undefined} />
        <Stat label="Total unit selisih" value={`${totalDelta > 0 ? '+' : ''}${totalDelta}`} tone={totalDelta < 0 ? 'danger' : totalDelta > 0 ? 'success' : undefined} />
        <Stat label="Batch diblokir" value={String(rows.filter((row) => row.isBlocked).length)} />
      </dl>

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e6ec] p-4 lg:p-5">
          <div className="flex flex-wrap gap-1 rounded-[10px] bg-[#f7f8fa] p-1" role="group" aria-label="Filter baris opname">
            {([
              { key: 'all' as RowFilter, label: 'Semua', count: rows.length },
              { key: 'uncounted' as RowFilter, label: 'Belum dihitung', count: rows.length - countedRows.length },
              { key: 'variance' as RowFilter, label: 'Berselisih', count: varianceRows.length },
            ]).map((tab) => (
              <button
                key={tab.key}
                type="button"
                aria-pressed={filter === tab.key}
                onClick={() => setFilter(tab.key)}
                className={cn(
                  'flex min-h-[36px] items-center gap-2 rounded-[6px] px-3 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]',
                  filter === tab.key ? 'bg-white font-semibold text-[#182230] shadow-sm' : 'text-[#5a6675]',
                )}
              >
                {tab.label}
                <span className={cn(
                  'rounded-full px-1.5 py-0.5 text-[11px] tabular-nums',
                  filter === tab.key ? 'bg-[#e2f2ee] text-[#0b564a]' : 'bg-[#e2e6ec] text-[#5a6675]',
                )}>
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger aria-label="Filter kategori" className="min-h-[38px] w-[160px] text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua kategori</SelectItem>
                {categoryOptions.map((category) => (
                  <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={rackFilter} onValueChange={setRackFilter}>
              <SelectTrigger aria-label="Filter rak" className="min-h-[38px] w-[130px] text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua rak</SelectItem>
                {rackOptions.map((rack) => (
                  <SelectItem key={rack} value={rack}>Rak {rack}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="relative min-w-[220px] flex-1 max-w-[340px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a94a3]" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari barang, SKU, atau batch…"
                className="min-h-[40px] w-full rounded-[10px] border border-[#cbd2dc] pl-9 pr-3 text-[14px] placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
              />
            </div>
            <div className="relative w-[210px]">
              <ScanBarcode className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a94a3]" aria-hidden="true" />
              <input
                type="text"
                value={scanBarcode}
                onChange={(event) => setScanBarcode(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleOpnameScan(scanBarcode);
                  }
                }}
                aria-label="Scan barcode opname"
                placeholder="Scan barcode…"
                className="min-h-[40px] w-full rounded-[10px] border border-[#cbd2dc] pl-9 pr-3 text-[14px] placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {validationMessage && attempted && (
          <div role="alert" className="mx-4 mt-4 rounded-[10px] border border-[#e8b4ae] bg-[#fbe8e5] px-3 py-2 text-[13px] text-[#a52b22] lg:mx-5">
            {validationMessage}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[940px]">
            <thead>
              <tr className="bg-[#f7f8fa] text-xs uppercase tracking-wider text-[#5a6675]">
                <th scope="col" className="p-4 text-left lg:px-5">Barang</th>
                <th scope="col" className="p-4 text-left lg:px-5">Batch / kedaluwarsa</th>
                <th scope="col" className="p-4 text-right lg:px-5">Stok sistem</th>
                <th scope="col" className="p-4 text-right lg:px-5">Fisik</th>
                <th scope="col" className="p-4 text-right lg:px-5">Selisih</th>
                <th scope="col" className="p-4 text-left lg:px-5">Alasan / catatan</th>
              </tr>
            </thead>
            <tbody>
              {productsLoading || batchesLoading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sm text-[#5a6675]">Memuat stok…</td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8">
                    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-center">
                      <PackageSearch className="h-6 w-6 text-[#8a94a3]" aria-hidden="true" />
                      <p className="m-0 text-sm font-medium text-[#182230]">
                        {rows.length === 0 ? 'Belum ada barang berstok' : 'Tidak ada baris yang cocok'}
                      </p>
                      <p className="m-0 text-xs text-[#5a6675]">
                        {rows.length === 0
                          ? 'Tambahkan produk lalu catat stok awal lewat Barang Masuk.'
                          : 'Ubah kata kunci atau filter untuk melihat baris lain.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const entry = counts[row.key];
                  const physical = readCount(entry);
                  const delta = physical === null ? null : physical - row.systemQty;
                  const unit = unitCodeByProduct.get(row.productId) ?? 'unit';
                  const reasonMissing = attempted && missingReasonKeys.includes(row.key);
                  const inputInvalid = attempted && invalidKeys.includes(row.key);

                  return (
                    <tr key={row.key} className="border-b border-[#e2e6ec] align-top last:border-b-0">
                      <td className="p-4 lg:px-5">
                        <p className="m-0 text-[13px] font-semibold text-[#182230]">{row.productName}</p>
                        <p className="m-0 mt-0.5 text-xs text-[#5a6675]">
                          {row.sku} · {unit}
                          {row.categoryId && categoryNameById.get(row.categoryId)
                            ? ` · ${categoryNameById.get(row.categoryId)}`
                            : ''}
                          {row.rack ? ` · Rak ${row.rack}` : ''}
                        </p>
                      </td>
                      <td className="p-4 lg:px-5">
                        {row.batchId ? (
                          <>
                            <p className="m-0 text-[13px] tabular-nums text-[#182230]">{row.batchNumber || 'Tanpa nomor'}</p>
                            <p className={cn(
                              'm-0 mt-0.5 text-xs',
                              row.expiryDate && row.expiryDate.getTime() < Date.now() ? 'font-medium text-[#a52b22]' : 'text-[#5a6675]',
                            )}>
                              {row.expiryDate ? `Exp ${formatDate(row.expiryDate)}` : 'Tanpa kedaluwarsa'}
                            </p>
                            {row.isBlocked && (
                              <span className="mt-1 inline-flex rounded-full bg-[#101828] px-2 py-0.5 text-[11px] font-medium text-white">
                                Diblokir
                              </span>
                            )}
                          </>
                        ) : (
                          <div className="grid gap-1.5">
                            <span className="inline-flex w-fit rounded-full bg-[#e8eef7] px-2 py-0.5 text-[11px] font-medium text-[#12507f]">
                              Batch baru
                            </span>
                            <input
                              type="text"
                              value={entry?.batchNumber ?? ''}
                              maxLength={100}
                              onChange={(event) => updateEntry(row.key, { batchNumber: event.target.value })}
                              placeholder="Nomor batch"
                              aria-label={`Nomor batch baru ${row.productName}`}
                              className="min-h-[34px] w-[150px] rounded-[6px] border border-[#cbd2dc] px-2 text-xs tabular-nums placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
                            />
                            <input
                              type="date"
                              value={entry?.expiryDate ?? ''}
                              onChange={(event) => updateEntry(row.key, { expiryDate: event.target.value })}
                              aria-label={`Kedaluwarsa batch baru ${row.productName}`}
                              className="min-h-[34px] w-[150px] rounded-[6px] border border-[#cbd2dc] px-2 text-xs tabular-nums focus:border-[#0f6d5f] focus:outline-none"
                            />
                          </div>
                        )}
                      </td>
                      <td className="p-4 text-right text-[13px] tabular-nums text-[#182230] lg:px-5">{row.systemQty}</td>
                      <td className="p-4 text-right lg:px-5">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={entry?.physical ?? ''}
                          onChange={(event) => updateEntry(row.key, { physical: event.target.value })}
                          placeholder="Isi"
                          aria-label={`Jumlah fisik ${row.productName} ${row.batchNumber}`}
                          className={cn(
                            'min-h-[38px] w-[96px] rounded-[6px] border px-2 text-right text-[13px] tabular-nums placeholder:text-[#5a6675] focus:outline-none focus:ring-2 focus:ring-[#e2f2ee]',
                            inputInvalid
                              ? 'border-[#a52b22]'
                              : physical !== null
                                ? 'border-[#0f6d5f]'
                                : 'border-[#cbd2dc] focus:border-[#0f6d5f]',
                          )}
                        />
                      </td>
                      <td className="p-4 text-right lg:px-5">
                        {delta === null ? (
                          <span className="text-[13px] text-[#8a94a3]">—</span>
                        ) : (
                          <span className={cn(
                            'text-[13px] font-semibold tabular-nums',
                            delta < 0 ? 'text-[#a52b22]' : delta > 0 ? 'text-[#136b3f]' : 'text-[#5a6675]',
                          )}>
                            {delta > 0 ? '+' : ''}{delta}
                          </span>
                        )}
                      </td>
                      <td className="p-4 lg:px-5">
                        {delta !== null && delta !== 0 ? (
                          <div className="grid gap-1.5">
                            <Select
                              value={entry?.reason || undefined}
                              onValueChange={(value) => updateEntry(row.key, { reason: value })}
                            >
                              <SelectTrigger
                                aria-label={`Alasan selisih ${row.productName}`}
                                className={cn(
                                  'min-h-[36px] w-[170px] rounded-[6px] text-xs',
                                  reasonMissing && 'border-[#a52b22]',
                                )}
                              >
                                <SelectValue placeholder="Pilih alasan" />
                              </SelectTrigger>
                              <SelectContent>
                                {OPNAME_REASONS.map((reason) => (
                                  <SelectItem key={reason} value={reason}>
                                    {OPNAME_REASON_LABELS[reason]}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <input
                              type="text"
                              value={entry?.note ?? ''}
                              maxLength={500}
                              onChange={(event) => updateEntry(row.key, { note: event.target.value })}
                              placeholder="Catatan (opsional)"
                              aria-label={`Catatan selisih ${row.productName}`}
                              className="min-h-[34px] w-[190px] rounded-[6px] border border-[#cbd2dc] px-2 text-xs placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
                            />
                          </div>
                        ) : (
                          <span className="text-[13px] text-[#8a94a3]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="sticky bottom-3 z-10 m-3 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#e2e6ec] bg-white/95 p-3 shadow-[0_1px_2px_rgba(16,24,40,.05),0_18px_40px_-28px_rgba(16,24,40,.35)] backdrop-blur lg:p-4">
          <p className="m-0 text-[13px] text-[#5a6675]">
            <strong className="text-[#182230] tabular-nums">{countedRows.length}</strong> batch dihitung
            {varianceRows.length > 0 && (
              <> · <strong className="text-[#a52b22] tabular-nums">{varianceRows.length}</strong> berselisih</>
            )}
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
              disabled={isPosting || !isOnline || pendingCount > 0 || isSyncing}
              title={!isOnline ? 'Butuh koneksi internet' : pendingCount > 0 ? 'Sinkronkan transaksi tertunda dulu' : undefined}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
            >
              {isPosting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              {isPosting ? 'Menyimpan…' : 'Posting opname'}
            </button>
          </div>
        </div>
      </section>

      {/* Posting confirmation */}
      <Dialog open={confirmOpen} onOpenChange={(open) => !isPosting && setConfirmOpen(open)}>
        <DialogContent className="w-[min(460px,92vw)] max-w-none gap-0 rounded-[14px] border-[#e2e6ec] bg-white p-0 shadow-none">
          <div className="grid gap-3 p-5">
            <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Posting opname?</DialogTitle>
            <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
              Stok {countedRows.length} batch akan disamakan dengan hasil hitung dan dokumen opname disimpan
              permanen. Perubahan tercatat per batch, bukan sebagai satu selisih produk.
            </DialogDescription>
            <dl className="grid grid-cols-2 gap-3 rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] p-3 text-[13px]">
              <div>
                <dt className="text-xs text-[#5a6675]">Tanggal hitung</dt>
                <dd className="m-0 mt-1 font-semibold tabular-nums text-[#182230]">{formatDate(`${countedDate}T00:00:00+07:00`)}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#5a6675]">Total selisih</dt>
                <dd className={cn('m-0 mt-1 font-semibold tabular-nums', totalDelta < 0 ? 'text-[#a52b22]' : 'text-[#136b3f]')}>
                  {totalDelta > 0 ? '+' : ''}{totalDelta} unit
                </dd>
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
              onClick={postOpname}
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
                  <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Opname tersimpan</DialogTitle>
                </div>
                <DialogDescription className="sr-only">
                  Ringkasan dokumen opname yang baru diposting.
                </DialogDescription>
                <p className="m-0 text-[13px] text-[#5a6675]">
                  Dokumen <strong className="tabular-nums text-[#182230]">{result.documentNumber}</strong> tercatat.
                  Stok lokal diperbarui setelah sinkronisasi berikutnya selesai.
                </p>
                <dl className="grid grid-cols-2 gap-3 rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] p-3 text-[13px]">
                  <div>
                    <dt className="text-xs text-[#5a6675]">Batch disesuaikan</dt>
                    <dd className="m-0 mt-1 font-semibold tabular-nums text-[#182230]">{result.adjusted}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#5a6675]">Total selisih</dt>
                    <dd className="m-0 mt-1 font-semibold tabular-nums text-[#182230]">
                      {result.totalDelta > 0 ? '+' : ''}{result.totalDelta} unit
                    </dd>
                  </div>
                </dl>
              </div>
              <DialogFooter className="flex-row justify-end gap-2 border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
                <button
                  type="button"
                  onClick={async () => {
                    setResult(null);
                    try {
                      await triggerSync();
                    } finally {
                      takeSnapshot();
                    }
                  }}
                  className="min-h-[42px] rounded-[10px] border border-[#cbd2dc] bg-white px-4 text-[13px] font-semibold text-[#475569] hover:border-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
                >
                  Hitung lagi
                </button>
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

      {/* Stock drifted while counting */}
      <Dialog open={conflicts !== null} onOpenChange={(open) => !open && setConflicts(null)}>
        <DialogContent className="w-[min(520px,92vw)] max-w-none gap-0 rounded-[14px] border-[#e2e6ec] bg-white p-0 shadow-none">
          <div className="grid gap-3 p-5">
            <div className="flex items-center gap-2 text-[#a52b22]">
              <TriangleAlert className="h-5 w-5" aria-hidden="true" />
              <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Stok berubah saat dihitung</DialogTitle>
            </div>
            <DialogDescription className="m-0 text-[13px] text-[#5a6675]">{conflictMessage}</DialogDescription>
            {conflicts && conflicts.length > 0 && (
              <ul className="m-0 grid max-h-56 list-none gap-2 overflow-y-auto p-0">
                {conflicts.map((conflict) => (
                  <li key={conflict.batchId} className="flex items-center justify-between gap-3 rounded-[8px] border border-[#e2e6ec] bg-[#f7f8fa] px-3 py-2 text-xs">
                    <span className="min-w-0">
                      <strong className="block truncate text-[#182230]">{conflict.productName}</strong>
                      <span className="text-[#5a6675]">{conflict.sku} · {conflict.batchNumber ?? 'tanpa nomor'}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-[#5a6675]">
                      dihitung {conflict.expectedQty} → sekarang {conflict.actualQty}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <DialogFooter className="flex-row justify-end border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
            <button
              type="button"
              onClick={() => { setConflicts(null); takeSnapshot(); }}
              className="min-h-[42px] rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
            >
              Muat ulang & hitung ulang
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* History */}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="w-[min(520px,92vw)] max-w-none gap-0 rounded-[14px] border-[#e2e6ec] bg-white p-0 shadow-none">
          <div className="grid gap-3 p-5">
            <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Riwayat opname</DialogTitle>
            <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
              Dua puluh dokumen terakhir di cabang ini.
            </DialogDescription>
            {historyError ? (
              <p role="alert" className="m-0 rounded-[8px] border border-[#e8b4ae] bg-[#fbe8e5] px-3 py-2 text-[13px] text-[#a52b22]">
                Riwayat tidak bisa dimuat. Periksa koneksi lalu buka lagi.
              </p>
            ) : history === null ? (
              <p className="m-0 flex items-center gap-2 text-[13px] text-[#5a6675]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat riwayat…
              </p>
            ) : history.length === 0 ? (
              <div className="rounded-[8px] border border-[#e2e6ec] bg-[#f7f8fa] p-4 text-center">
                <p className="m-0 text-[13px] font-medium text-[#182230]">Belum ada opname tersimpan</p>
                <p className="m-0 mt-1 text-xs text-[#5a6675]">Dokumen pertama akan muncul setelah Anda posting hasil hitung.</p>
              </div>
            ) : (
              <ul className="m-0 grid max-h-[360px] list-none gap-2 overflow-y-auto p-0">
                {history.map((entry) => (
                  <li key={entry.id} className={cn('rounded-[8px] border border-[#e2e6ec] px-3 py-2.5', entry.status === 'void' && 'bg-[#f7f8fa]')}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <strong className="text-[13px] tabular-nums text-[#182230]">{entry.documentNumber}</strong>
                        <span className={cn(
                          'rounded-full px-2 py-0.5 text-[11px] font-medium',
                          entry.status === 'void' ? 'bg-[#e2e6ec] text-[#5a6675]' : 'bg-[#e3f4e9] text-[#136b3f]',
                        )}>
                          {entry.status === 'void' ? 'Dibatalkan' : 'Posted'}
                        </span>
                      </div>
                      <span className="text-xs text-[#5a6675]">{formatDate(entry.countedAt)}</span>
                    </div>
                    <p className="m-0 mt-1 text-xs text-[#5a6675]">
                      {entry.userName ?? 'Admin'} · {entry.countedRows} baris dihitung · {entry.adjustedRows} disesuaikan
                      <span className={cn('ml-1 font-semibold tabular-nums', entry.totalDelta < 0 ? 'text-[#a52b22]' : 'text-[#136b3f]')}>
                        ({entry.totalDelta > 0 ? '+' : ''}{entry.totalDelta})
                      </span>
                    </p>
                    {entry.status === 'void' ? (
                      <p className="m-0 mt-1 text-xs text-[#5a6675]">
                        Dibatalkan {entry.voidedAt ? formatDate(entry.voidedAt) : ''} oleh {entry.voidedBy ?? 'Admin'}
                        {entry.voidReason ? ` · ${entry.voidReason}` : ''}
                      </p>
                    ) : entry.notes ? (
                      <p className="m-0 mt-1 text-xs italic text-[#5a6675]">{entry.notes}</p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void openDetail(entry.id)}
                      disabled={detailLoading}
                      className="mt-2 inline-flex min-h-[32px] items-center rounded-[8px] border border-[#cbd2dc] bg-white px-3 text-xs font-semibold text-[#0f6d5f] hover:border-[#0f6d5f] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
                    >
                      {detailLoading ? 'Memuat…' : 'Lihat detail'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <DialogFooter className="flex-row justify-end border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="min-h-[42px] rounded-[10px] border border-[#cbd2dc] bg-white px-4 text-[13px] font-semibold text-[#475569] hover:border-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
            >
              Tutup
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Opname detail */}
      <Dialog open={!!detail} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="w-[min(560px,94vw)] max-w-none gap-0 rounded-[14px] border-[#e2e6ec] bg-white p-0 shadow-none">
          {detail && (
            <>
              <div className="grid gap-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <DialogTitle className="m-0 text-lg font-bold tabular-nums text-[#182230]">
                    {detail.documentNumber}
                  </DialogTitle>
                  <span className={cn(
                    'rounded-full px-2 py-0.5 text-[11px] font-medium',
                    detail.status === 'void' ? 'bg-[#e2e6ec] text-[#5a6675]' : 'bg-[#e3f4e9] text-[#136b3f]',
                  )}>
                    {detail.status === 'void' ? 'Dibatalkan' : 'Posted'}
                  </span>
                </div>
                <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
                  {formatDate(detail.countedAt)} · {detail.userName ?? 'Admin'}
                  {detail.notes ? ` · ${detail.notes}` : ''}
                </DialogDescription>
                {detail.status === 'void' && (
                  <p className="m-0 rounded-[8px] border border-[#e2e6ec] bg-[#f7f8fa] px-3 py-2 text-xs text-[#5a6675]">
                    Dibatalkan {detail.voidedAt ? formatDate(detail.voidedAt) : ''} oleh {detail.voidedBy ?? 'Admin'}
                    {detail.voidReason ? ` · ${detail.voidReason}` : ''}
                  </p>
                )}
                <div className="max-h-[340px] overflow-auto rounded-[8px] border border-[#e2e6ec]">
                  <table className="w-full min-w-[500px]">
                    <thead>
                      <tr className="bg-[#f7f8fa] text-[11px] uppercase tracking-wider text-[#5a6675]">
                        <th scope="col" className="p-2.5 text-left">Barang</th>
                        <th scope="col" className="p-2.5 text-left">Batch</th>
                        <th scope="col" className="p-2.5 text-right">Sistem</th>
                        <th scope="col" className="p-2.5 text-right">Fisik</th>
                        <th scope="col" className="p-2.5 text-right">Selisih</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.items.map((item) => (
                        <tr key={item.id} className="border-t border-[#e2e6ec] align-top">
                          <td className="p-2.5 text-xs">
                            <strong className="block text-[#182230]">{item.productName}</strong>
                            <span className="text-[#5a6675]">{item.sku}</span>
                            {item.reason && (
                              <span className="mt-0.5 block text-[#5a6675]">
                                {OPNAME_REASON_LABELS[item.reason as keyof typeof OPNAME_REASON_LABELS] ?? item.reason}
                              </span>
                            )}
                            {item.note && <span className="mt-0.5 block italic text-[#5a6675]">{item.note}</span>}
                          </td>
                          <td className="p-2.5 text-xs tabular-nums text-[#5a6675]">
                            {item.batchNumber || '—'}
                            <span className="block">
                              {item.expiryDate ? formatDate(item.expiryDate) : 'tanpa expiry'}
                            </span>
                          </td>
                          <td className="p-2.5 text-right text-xs tabular-nums text-[#182230]">{item.systemQty}</td>
                          <td className="p-2.5 text-right text-xs tabular-nums text-[#182230]">{item.physicalQty}</td>
                          <td className={cn(
                            'p-2.5 text-right text-xs font-semibold tabular-nums',
                            item.delta < 0 ? 'text-[#a52b22]' : item.delta > 0 ? 'text-[#136b3f]' : 'text-[#5a6675]',
                          )}>
                            {item.delta > 0 ? '+' : ''}{item.delta}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <DialogFooter className="flex-row flex-wrap justify-end gap-2 border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
                {detail.status === 'posted' && (
                  <button
                    type="button"
                    onClick={startVoid}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-[10px] border border-[#e8b4ae] bg-white px-4 text-[13px] font-semibold text-[#a52b22] hover:bg-[#fbe8e5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a52b22]"
                  >
                    <Ban className="h-4 w-4" aria-hidden="true" />
                    Batalkan opname
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetail(null)}
                  className="min-h-[42px] rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
                >
                  Tutup
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Void confirmation */}
      <Dialog
        open={!!voidTarget}
        onOpenChange={(open) => {
          if (!open && !isVoiding) {
            setVoidTarget(null);
            setVoidConflicts(null);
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
                  <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Batalkan opname?</DialogTitle>
                </div>
                <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
                  Stok batch akan dikembalikan ke qty sebelum opname {voidTarget.documentNumber}. Pembatalan
                  ditolak jika batch sudah berubah karena penjualan atau dokumen lain.
                </DialogDescription>
                <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
                  Alasan pembatalan
                  <textarea
                    value={voidReason}
                    maxLength={500}
                    onChange={(event) => setVoidReason(event.target.value)}
                    placeholder="Misal: salah input qty fisik"
                    className="min-h-[84px] rounded-[10px] border border-[#cbd2dc] px-3 py-2 text-[14px] text-[#182230] placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
                  />
                </label>
                {voidError && (
                  <p role="alert" className="m-0 rounded-[8px] border border-[#e8b4ae] bg-[#fbe8e5] px-3 py-2 text-[13px] text-[#a52b22]">
                    {voidError}
                  </p>
                )}
                {voidConflicts && voidConflicts.length > 0 && (
                  <ul className="m-0 grid max-h-40 list-none gap-1.5 overflow-y-auto p-0">
                    {voidConflicts.map((conflict) => (
                      <li key={`${conflict.productName}-${conflict.batchNumber ?? ''}`} className="flex items-center justify-between gap-2 rounded-[8px] border border-[#e2e6ec] bg-[#f7f8fa] px-3 py-2 text-xs">
                        <span className="min-w-0 truncate text-[#182230]">
                          {conflict.productName} · {conflict.batchNumber ?? 'tanpa nomor'}
                        </span>
                        <span className="shrink-0 tabular-nums text-[#5a6675]">
                          opname {conflict.expectedQty} → sekarang {conflict.actualQty}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <DialogFooter className="flex-row justify-end gap-2 border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
                <button
                  type="button"
                  onClick={() => { setVoidTarget(null); setVoidConflicts(null); setVoidError(''); }}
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
                  {isVoiding ? 'Membatalkan…' : 'Batalkan opname'}
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
