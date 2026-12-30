'use client';

import { useCallback, useEffect, useMemo, useRef, useState, startTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft, Ban, CheckCircle2, Eye, Loader2, PackageMinus, Printer, RotateCcw, Search, TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';

import { useInventoryBatches } from '@/features/inventory/hooks/useInventoryBatches';
import { useKeyboardScanner } from '@/features/pos/hardware/useKeyboardScanner';
import { apiFetch, decodeSessionRole } from '@/core/auth/client';
import { cn, formatDate } from '@/shared/utils';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle,
} from '@/shared/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/shared/components/ui/select';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';
import {
  STOCK_OUT_REASONS, STOCK_OUT_REASON_LABELS,
} from '@/features/inventory/stockOut';
import { buildStockOutSheetHtml } from '@/features/inventory/stockOutSheet';
import {
  fetchAllStockOutItems,
  type StockOutDetailItem,
} from '@/features/inventory/stockOutRows';
import { formatIDR } from '@/shared/utils';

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
  isBlocked: boolean;
}

interface HistoryEntry {
  id: string;
  documentNumber: string;
  outDate: string;
  userName: string | null;
  reason: string;
  notes: string | null;
  supplierName: string | null;
  totalCost: number;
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

interface SupplierOption {
  id: string;
  name: string;
}

interface StockOutDetail {
  id: string;
  documentNumber: string;
  outDate: string;
  reason: string;
  notes: string | null;
  supplierName: string | null;
  totalCost: number;
  status: string;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  userName: string | null;
  items: StockOutDetailItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface SupplierCreditRow {
  id: string;
  documentNumber: string;
  creditDate: string;
  supplierName: string;
  totalCost: number;
  status: string;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  stockOutNumber: string;
}

interface SupplierCreditData {
  summary: { postedTotal: number; postedCount: number };
  rows: SupplierCreditRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const toDateInput = (date: Date | null): string => {
  if (!date) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const todayInput = (): string => toDateInput(new Date());

export default function StockOutPage() {
  const [now] = useState(() => Date.now());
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
  useEffect(() => {
    const role = decodeSessionRole();
    if (role === 'admin' || role === 'owner') startTransition(() => setIsAdmin(true));
    else router.replace('/inventory');
  }, [router]);

  const [outDate, setOutDate] = useState(todayInput);
  const [reason, setReason] = useState('damaged');
  const [supplierId, setSupplierId] = useState('');
  const [selectedSupplierName, setSelectedSupplierName] = useState('');
  const [notes, setNotes] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [knownRows, setKnownRows] = useState<Record<string, BatchRow>>({});
  const [prefillRow, setPrefillRow] = useState<BatchRow | null>(null);
  const [rowNotes, setRowNotes] = useState<Record<string, string>>({});
  const [attempted, setAttempted] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const requestIdRef = useRef(crypto.randomUUID());
  const [result, setResult] = useState<{ documentNumber: string; totalQty: number; rows: number } | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [conflictMessage, setConflictMessage] = useState('');

  const [history, setHistory] = useState<{
    data: HistoryEntry[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  } | null>(null);
  const [historyPageSize, setHistoryPageSize] = useState<PageSize>(10);
  const [historyError, setHistoryError] = useState(false);
  const [detail, setDetail] = useState<StockOutDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [printingDetail, setPrintingDetail] = useState(false);
  const [detailPageSize, setDetailPageSize] = useState<PageSize>(10);
  const [credits, setCredits] = useState<SupplierCreditData | null>(null);
  const [creditsPageSize, setCreditsPageSize] = useState<PageSize>(10);
  const [voidTarget, setVoidTarget] = useState<HistoryEntry | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);
  const [voidError, setVoidError] = useState('');
  const [prefillBatch, setPrefillBatch] = useState<string | null>(null);
  const prefillFocused = useRef(false);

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
        isBlocked: row.isBlocked,
      };
    }
    return next;
  }, [batchRows]);

  const pageRows = useMemo(() => Object.values(batchRowMap), [batchRowMap]);
  const rows = useMemo(
    () => (prefillRow && !pageRows.some((row) => row.batchId === prefillRow.batchId)
      ? [prefillRow, ...pageRows]
      : pageRows),
    [pageRows, prefillRow],
  );

  useEffect(() => {
    if (Object.keys(batchRowMap).length === 0) return;
    startTransition(() => setKnownRows((prev) => ({ ...prev, ...batchRowMap })));
  }, [batchRowMap]);

  useEffect(() => {
    if (prefillRow) {
      startTransition(() => setKnownRows((prev) => ({ ...prev, [prefillRow.batchId]: prefillRow })));
    }
  }, [prefillRow]);

  useEffect(() => {
    // The return action on the expiry page arrives here with the batch preselected.
    const params = new URLSearchParams(window.location.search);
    const batch = params.get('batch');
    const requestedReason = params.get('reason');
    startTransition(() => {
      if (requestedReason && (STOCK_OUT_REASONS as readonly string[]).includes(requestedReason)) {
        setReason(requestedReason);
      }
      if (batch) setPrefillBatch(batch);
    });
  }, []);

  useEffect(() => {
    if (!prefillBatch) {
      startTransition(() => setPrefillRow(null));
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({
      limit: '1',
      batchId: prefillBatch,
      positiveOnly: '1',
    });
    apiFetch(`/api/inventory/batches?${params.toString()}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('failed'))))
      .then((json: { data?: Array<{
        batchId: string | null;
        productId: string;
        productName: string;
        sku: string;
        unitId: string | null;
        unitCode: string | null;
        batchNumber: string | null;
        expiryDate: string | null;
        currentQty: number;
        isBlocked: boolean;
      }> }) => {
        const row = json.data?.[0];
        if (!row?.batchId) {
          setPrefillRow(null);
          return;
        }
        setPrefillRow({
          batchId: row.batchId,
          productId: row.productId,
          productName: row.productName,
          sku: row.sku,
          unitId: row.unitId,
          unitCode: row.unitCode ?? 'unit',
          batchNumber: row.batchNumber ?? '',
          expiryDate: row.expiryDate ? new Date(row.expiryDate) : null,
          currentQty: row.currentQty,
          isBlocked: row.isBlocked,
        });
      })
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setPrefillRow(null);
      });
    return () => controller.abort();
  }, [prefillBatch]);

  const loadHistory = useCallback(async (targetPage = 1, targetSize = historyPageSize) => {
    setHistoryError(false);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(targetSize),
      });
      const res = await apiFetch(`/api/inventory/stock-out?${params.toString()}`);
      if (!res.ok) throw new Error('failed');
      setHistory(await res.json());
    } catch {
      setHistoryError(true);
    }
  }, [historyPageSize]);

  const loadCredits = useCallback(async (targetPage = 1, targetSize = creditsPageSize) => {
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(targetSize),
      });
      const res = await apiFetch(`/api/inventory/supplier-credits?${params.toString()}`);
      if (!res.ok) throw new Error('failed');
      setCredits((await res.json()) as SupplierCreditData);
    } catch {
      setCredits({
        summary: { postedTotal: 0, postedCount: 0 },
        rows: [],
        pagination: { page: 1, limit: targetSize, total: 0, totalPages: 1 },
      });
    }
  }, [creditsPageSize]);

  useEffect(() => {
    startTransition(() => {
      if (isAdmin) void loadHistory();
    });
  }, [isAdmin, loadHistory]);

  useEffect(() => {
    startTransition(() => {
      if (isAdmin) void loadCredits();
    });
  }, [isAdmin, loadCredits]);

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

  const totalQty = selectedRows.reduce((sum, row) => {
    const parsed = readQty(qty[row.batchId]);
    return sum + (parsed ?? 0);
  }, 0);

  const filteredRows = rows;

  const validationMessage = (() => {
    if (!outDate) return 'Tanggal barang keluar wajib diisi.';
    if (reason === 'return_supplier' && !supplierId) return 'Supplier wajib dipilih untuk retur supplier.';
    if (selectedRows.length === 0) return 'Isi qty minimal satu batch.';
    if (invalidKeys.length > 0) return 'Qty harus bilangan bulat antara 1 dan stok batch.';
    return '';
  })();

  const requestPosting = () => {
    setAttempted(true);
    if (validationMessage) return;
    setConfirmOpen(true);
  };

  const postStockOut = async () => {
    setIsPosting(true);
    try {
      const res = await apiFetch('/api/inventory/stock-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: requestIdRef.current,
          outDate,
          reason,
          ...(reason === 'return_supplier' && supplierId ? { supplierId } : {}),
          notes: notes.trim() || undefined,
          rows: selectedRows.map((row) => ({
            batchId: row.batchId,
            qty: readQty(qty[row.batchId]),
            ...(rowNotes[row.batchId]?.trim() ? { note: rowNotes[row.batchId].trim() } : {}),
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
        throw new Error(data.error ?? 'Gagal menyimpan barang keluar');
      }

      const data = (await res.json()) as {
        documentNumber: string;
        totalQty: number;
        rows: number;
      };
      setResult(data);
      setConfirmOpen(false);
      setQty({});
      setRowNotes({});
      setKnownRows({});
      setPrefillRow(null);
      setAttempted(false);
      requestIdRef.current = crypto.randomUUID();
      toast.success(`Barang keluar ${data.documentNumber} tersimpan.`);
      await refetchStock();
      void loadHistory();
      void loadCredits();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan barang keluar');
    } finally {
      setIsPosting(false);
    }
  };

  const submitVoid = async () => {    if (!voidTarget) return;
    if (!voidReason.trim()) {
      setVoidError('Alasan pembatalan wajib diisi.');
      return;
    }
    setIsVoiding(true);
    setVoidError('');
    try {
      const res = await apiFetch(`/api/inventory/stock-out/${voidTarget.id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Gagal membatalkan barang keluar');
      }
      toast.success(`Barang keluar ${voidTarget.documentNumber} dibatalkan.`);
      setVoidTarget(null);
      setVoidReason('');
      setHistory(null);
      await loadHistory();
      void loadCredits();
      await refetchStock();
    } catch (error) {
      setVoidError(error instanceof Error ? error.message : 'Gagal membatalkan barang keluar');
    } finally {
      setIsVoiding(false);
    }
  };

  const openDetail = async (id: string, targetPage = 1, targetSize = detailPageSize) => {
    setDetailLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(targetSize),
      });
      const res = await apiFetch(`/api/inventory/stock-out/${id}?${params.toString()}`);
      if (!res.ok) throw new Error('failed');
      setDetail((await res.json()) as StockOutDetail);
    } catch {
      toast.error('Detail barang keluar tidak bisa dimuat.');
    } finally {
      setDetailLoading(false);
    }
  };

  const printDetail = async (doc: StockOutDetail) => {
    if (printingDetail) return;
    setPrintingDetail(true);
    // Open before fetching so the browser treats the new tab as part of the click gesture.
    const win = window.open('', '_blank', 'width=920,height=720');
    if (!win) {
      toast.error('Popup diblokir. Izinkan popup untuk mencetak dokumen.');
      setPrintingDetail(false);
      return;
    }
    try {
      const allItems = await fetchAllStockOutItems(doc.id);
      const html = buildStockOutSheetHtml({
        documentNumber: doc.documentNumber,
        outDate: doc.outDate,
        reason: doc.reason,
        notes: doc.notes,
        supplierName: doc.supplierName,
        totalCost: doc.totalCost,
        userName: doc.userName,
        items: allItems.map((item) => ({
          productName: item.productName,
          sku: item.sku,
          batchNumber: item.batchNumber,
          expiryDate: item.expiryDate,
          qty: item.qty,
          unitCost: item.unitCost,
        })),
      });
      win.document.write(html);
      win.document.close();
      win.focus();
      win.print();
    } catch (error) {
      win.close();
      toast.error(error instanceof Error ? error.message : 'Gagal memuat detail untuk dicetak');
    } finally {
      setPrintingDetail(false);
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
          <h2 className="m-0 mt-2 text-[15px] font-semibold text-[#182230]">Barang keluar</h2>
          <p className="m-0 mt-1 text-[13px] text-[#5a6675]">
            Catat barang rusak, kedaluwarsa, hilang, atau retur supplier. Stok batch dan kartu stok langsung berkurang.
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
        <div className="grid gap-4 md:grid-cols-[180px_220px_1fr]">
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Tanggal
            <input
              type="date"
              value={outDate}
              onChange={(event) => setOutDate(event.target.value)}
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Alasan
            <Select
              value={reason}
              onValueChange={(value) => {
                setReason(value);
                if (value !== 'return_supplier') setSupplierId('');
              }}
            >
              <SelectTrigger aria-label="Alasan barang keluar">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STOCK_OUT_REASONS.map((value) => (
                  <SelectItem key={value} value={value}>
                    {STOCK_OUT_REASON_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Catatan dokumen (opsional)
            <input
              type="text"
              value={notes}
              maxLength={1000}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Misal: kemasan bocor saat pembongkaran"
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
        </div>
        {reason === 'return_supplier' && (
          <label className="mt-4 grid max-w-[420px] gap-1.5 text-xs font-medium text-[#5a6675]">
            Supplier tujuan retur
            <AsyncSearchableSelect<SupplierOption>
              endpoint="/api/suppliers"
              searchParam="q"
              pageSizeParam="pageSize"
              extraQuery="sort=name"
              value={supplierId}
              onValueChange={(value) => {
                setSupplierId(value);
                if (!value) setSelectedSupplierName('');
              }}
              onSelectRow={(supplier) => setSelectedSupplierName(supplier.name)}
              mapOption={(supplier) => ({ value: supplier.id, label: supplier.name })}
              placeholder="Pilih supplier…"
              searchPlaceholder="Cari supplier…"
              emptyMessage="Supplier tidak ditemukan."
              ariaLabel="Supplier retur"
            />
          </label>
        )}
      </section>

      {prefillBatch && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#e8eef7] bg-[#e8eef7] px-4 py-3 text-[13px] text-[#12507f]">
          <span>
            Batch dari halaman kedaluwarsa sudah ditandai. Isi qty yang diretur, lalu posting barang keluar.
          </span>
          <button
            type="button"
            onClick={() => { setPrefillBatch(null); setSearch(''); }}
            className="rounded-[8px] border border-[#12507f] px-3 py-1.5 text-xs font-semibold hover:bg-white/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#12507f]"
          >
            Hapus tanda
          </button>
        </div>
      )}

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e6ec] p-4 lg:p-5">
          <div>
            <h2 className="m-0 text-[15px] font-semibold">Pilih batch</h2>
            <p className="m-0 mt-1 text-xs text-[#5a6675]">Hanya batch yang masih memiliki stok.</p>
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
          <table className="w-full min-w-[820px]">
            <thead>
              <tr className="bg-[#f7f8fa] text-xs uppercase tracking-wider text-[#5a6675]">
                <th scope="col" className="p-4 text-left lg:px-5">Barang</th>
                <th scope="col" className="p-4 text-left lg:px-5">Batch / kedaluwarsa</th>
                <th scope="col" className="p-4 text-right lg:px-5">Stok</th>
                <th scope="col" className="p-4 text-right lg:px-5">Keluar</th>
                <th scope="col" className="p-4 text-left lg:px-5">Catatan baris</th>
              </tr>
            </thead>
            <tbody>
              {stockLoading && rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-left text-sm text-[#5a6675] sm:text-center">Memuat stok…</td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-left text-sm text-[#5a6675] sm:text-center">
                    {debouncedSearch.trim() ? 'Tidak ada batch yang cocok.' : 'Tidak ada batch dengan stok.'}
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const value = qty[row.batchId] ?? '';
                  const invalid = attempted && invalidKeys.includes(row.batchId);
                  const unit = row.unitCode;
                  const isPrefill = row.batchId === prefillBatch;
                  return (
                    <tr
                      key={row.batchId}
                      className={cn(
                        'border-b border-[#e2e6ec] align-top last:border-b-0',
                        isPrefill && 'bg-[#f0faf8]',
                      )}
                    >
                      <td className="p-4 lg:px-5">
                        <p className="m-0 text-[13px] font-semibold text-[#182230]">{row.productName}</p>
                        <p className="m-0 mt-0.5 text-xs text-[#5a6675]">{row.sku} · {unit}</p>
                      </td>
                      <td className="p-4 lg:px-5">
                        <p className="m-0 text-[13px] tabular-nums text-[#182230]">{row.batchNumber || 'Tanpa nomor'}</p>
                        <p className={cn(
                          'm-0 mt-0.5 text-xs',
                          row.expiryDate && row.expiryDate.getTime() < now ? 'font-medium text-[#a52b22]' : 'text-[#5a6675]',
                        )}>
                          {row.expiryDate ? `Exp ${formatDate(row.expiryDate)}` : 'Tanpa kedaluwarsa'}
                        </p>
                        {row.isBlocked && (
                          <span className="mt-1 inline-flex rounded-full bg-[#101828] px-2 py-0.5 text-[11px] font-medium text-white">
                            Diblokir
                          </span>
                        )}
                      </td>
                      <td className="p-4 text-right text-[13px] tabular-nums text-[#182230] lg:px-5">{row.currentQty}</td>
                      <td className="p-4 text-right lg:px-5">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={value}
                          ref={(el) => {
                            if (el && isPrefill && !prefillFocused.current) {
                              prefillFocused.current = true;
                              el.focus();
                              el.scrollIntoView({ block: 'center', behavior: 'smooth' });
                            }
                          }}
                          onChange={(event) => setQty((prev) => ({ ...prev, [row.batchId]: event.target.value }))}
                          placeholder="0"
                          aria-label={`Qty keluar ${row.productName} ${row.batchNumber}`}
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
                      <td className="p-4 lg:px-5">
                        <input
                          type="text"
                          value={rowNotes[row.batchId] ?? ''}
                          maxLength={500}
                          onChange={(event) => setRowNotes((prev) => ({ ...prev, [row.batchId]: event.target.value }))}
                          placeholder="Rusak, penyok, …"
                          aria-label={`Catatan ${row.productName} ${row.batchNumber}`}
                          className="min-h-[34px] w-[190px] rounded-[6px] border border-[#cbd2dc] px-2 text-xs placeholder:text-[#5a6675] focus:border-[#0f6d5f] focus:outline-none"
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
            <strong className="text-[#182230] tabular-nums">{selectedRows.length}</strong> batch dipilih ·{' '}
            <strong className="text-[#182230] tabular-nums">{totalQty}</strong> unit keluar
          </p>
          <div className="flex items-center gap-2">
            <Link
              href="/inventory"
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
              {isPosting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <PackageMinus className="h-4 w-4" aria-hidden="true" />}
              {isPosting ? 'Menyimpan…' : 'Posting barang keluar'}
            </button>
          </div>
        </div>
      </section>

      {/* Recent documents */}
      <section className="rounded-[14px] border border-[#e2e6ec] bg-white">
        <div className="border-b border-[#e2e6ec] p-4 lg:p-5">
          <h2 className="m-0 text-[15px] font-semibold">Barang keluar terakhir</h2>
          <p className="m-0 mt-1 text-xs text-[#5a6675]">Riwayat dokumen barang keluar di cabang ini.</p>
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
            <p className="m-0 text-[13px] text-[#5a6675]">Belum ada barang keluar tercatat.</p>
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
                      {formatDate(entry.outDate)} · {STOCK_OUT_REASON_LABELS[entry.reason as keyof typeof STOCK_OUT_REASON_LABELS] ?? entry.reason} · {entry.userName ?? 'Admin'}
                    </p>
                    {entry.reason === 'return_supplier' && (
                      <p className="m-0 mt-0.5 text-xs text-[#5a6675]">
                        Retur ke {entry.supplierName ?? '—'} · nilai kredit {formatIDR(entry.totalCost)}
                      </p>
                    )}
                    {entry.status === 'void' && (
                      <p className="m-0 mt-0.5 text-xs text-[#5a6675]">
                        Dibatalkan {entry.voidedAt ? formatDate(entry.voidedAt) : ''} oleh {entry.voidedBy ?? 'Admin'}
                        {entry.voidReason ? ` · ${entry.voidReason}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs tabular-nums text-[#5a6675]">{entry.rows} batch · {entry.totalQty} unit</span>
                    <button
                      type="button"
                      onClick={() => void openDetail(entry.id)}
                      disabled={detailLoading}
                      className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[8px] border border-[#cbd2dc] bg-white px-2.5 text-xs font-semibold text-[#0f6d5f] hover:border-[#0f6d5f] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Lihat
                    </button>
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
              onPageSizeChange={setHistoryPageSize}
            />
          )}
        </div>
      </section>

      {/* Supplier credits */}
      <section className="rounded-[14px] border border-[#e2e6ec] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e6ec] p-4 lg:p-5">
          <div>
            <h2 className="m-0 text-[15px] font-semibold">Kredit retur supplier</h2>
            <p className="m-0 mt-1 text-xs text-[#5a6675]">
              Nilai retur yang mengurangi utang ke supplier. Void barang keluar otomatis memvoid kreditnya.
            </p>
          </div>
          <span className="rounded-full bg-[#e8eef7] px-3 py-1 text-xs font-medium text-[#12507f]">
            {credits?.summary.postedCount ?? 0} kredit · {formatIDR(credits?.summary.postedTotal ?? 0)}
          </span>
        </div>
        <div className="p-4 lg:p-5">
          {credits === null ? (
            <p className="m-0 flex items-center gap-2 text-[13px] text-[#5a6675]">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat kredit…
            </p>
          ) : credits.rows.length === 0 ? (
            <p className="m-0 text-[13px] text-[#5a6675]">Belum ada retur supplier dengan kredit.</p>
          ) : (
            <ul className="m-0 grid list-none gap-2 p-0">
              {credits.rows.map((credit) => (
                <li
                  key={credit.id}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#e2e6ec] px-3 py-2.5',
                    credit.status === 'void' && 'bg-[#f7f8fa]',
                  )}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <strong className="text-[13px] tabular-nums text-[#182230]">{credit.documentNumber}</strong>
                      <span className={cn(
                        'rounded-full px-2 py-0.5 text-[11px] font-medium',
                        credit.status === 'void' ? 'bg-[#e2e6ec] text-[#5a6675]' : 'bg-[#e3f4e9] text-[#136b3f]',
                      )}>
                        {credit.status === 'void' ? 'Dibatalkan' : 'Posted'}
                      </span>
                    </div>
                    <p className="m-0 mt-0.5 text-xs text-[#5a6675]">
                      {credit.supplierName} · {formatDate(credit.creditDate)} · dari {credit.stockOutNumber}
                    </p>
                    {credit.status === 'void' && (
                      <p className="m-0 mt-0.5 text-xs text-[#5a6675]">
                        Dibatalkan {credit.voidedAt ? formatDate(credit.voidedAt) : ''} oleh {credit.voidedBy ?? 'Admin'}
                        {credit.voidReason ? ` · ${credit.voidReason}` : ''}
                      </p>
                    )}
                  </div>
                  <span className="text-[13px] font-semibold tabular-nums text-[#182230]">
                    {formatIDR(credit.totalCost)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {credits && credits.rows.length > 0 && (
            <TablePagination
              page={credits.pagination.page}
              pageSize={creditsPageSize}
              total={credits.pagination.total}
              totalPages={credits.pagination.totalPages}
              onPageChange={(next) => void loadCredits(next, creditsPageSize)}
              onPageSizeChange={setCreditsPageSize}
            />
          )}
        </div>
      </section>

      {/* Confirm */}
      <Dialog open={confirmOpen} onOpenChange={(open) => !isPosting && setConfirmOpen(open)}>
        <DialogContent className="w-[min(460px,92vw)] max-w-none gap-0 rounded-[14px] border-[#e2e6ec] bg-white p-0 shadow-none">
          <div className="grid gap-3 p-5">
            <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Posting barang keluar?</DialogTitle>
            <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
              {selectedRows.length} batch ({totalQty} unit) akan dikurangi dari stok dan dicatat di kartu stok.
            </DialogDescription>
            <dl className="grid grid-cols-2 gap-3 rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] p-3 text-[13px]">
              <div>
                <dt className="text-xs text-[#5a6675]">Alasan</dt>
                <dd className="m-0 mt-1 font-semibold text-[#182230]">
                  {STOCK_OUT_REASON_LABELS[reason as keyof typeof STOCK_OUT_REASON_LABELS]}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#5a6675]">Tanggal</dt>
                <dd className="m-0 mt-1 font-semibold tabular-nums text-[#182230]">
                  {formatDate(`${outDate}T00:00:00+07:00`)}
                </dd>
              </div>
            </dl>
            {reason === 'return_supplier' && (
              <p className="m-0 text-[13px] text-[#5a6675]">
                Supplier: <strong className="text-[#182230]">{selectedSupplierName || '—'}</strong>
              </p>
            )}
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
              onClick={postStockOut}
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
                  <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Barang keluar tersimpan</DialogTitle>
                </div>
                <DialogDescription className="sr-only">Dokumen barang keluar berhasil diposting.</DialogDescription>
                <p className="m-0 text-[13px] text-[#5a6675]">
                  Dokumen <strong className="tabular-nums text-[#182230]">{result.documentNumber}</strong> mencatat{' '}
                  {result.rows} batch · {result.totalQty} unit. Stok diperbarui dari server.
                </p>
              </div>
              <DialogFooter className="flex-row justify-end border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
                <button
                  type="button"
                  onClick={() => { setResult(null); router.push('/inventory'); }}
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
              onClick={() => { setConflicts(null); setQty({}); setRowNotes({}); setKnownRows({}); setPrefillRow(null); void refetchStock(); void loadHistory(); }}
              className="min-h-[42px] rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
            >
              Muat ulang data
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail */}
      <Dialog open={!!detail} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="w-[min(600px,94vw)] max-w-none gap-0 rounded-[14px] border-[#e2e6ec] bg-white p-0 shadow-none">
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
                  {formatDate(detail.outDate)} · {STOCK_OUT_REASON_LABELS[detail.reason as keyof typeof STOCK_OUT_REASON_LABELS] ?? detail.reason} · {detail.userName ?? 'Admin'}
                </DialogDescription>
                {detail.supplierName && (
                  <p className="m-0 text-[13px] text-[#5a6675]">
                    Supplier: <strong className="text-[#182230]">{detail.supplierName}</strong>
                    {' '}· nilai kredit <strong className="text-[#182230]">{formatIDR(detail.totalCost)}</strong>
                  </p>
                )}
                {detail.notes && <p className="m-0 text-[13px] italic text-[#5a6675]">{detail.notes}</p>}
                {detail.status === 'void' && (
                  <p className="m-0 rounded-[8px] border border-[#e2e6ec] bg-[#f7f8fa] px-3 py-2 text-xs text-[#5a6675]">
                    Dibatalkan {detail.voidedAt ? formatDate(detail.voidedAt) : ''} oleh {detail.voidedBy ?? 'Admin'}
                    {detail.voidReason ? ` · ${detail.voidReason}` : ''}
                  </p>
                )}
                <div className="max-h-[340px] overflow-auto rounded-[8px] border border-[#e2e6ec]">
                  <table className="w-full min-w-[520px]">
                    <thead>
                      <tr className="bg-[#f7f8fa] text-[11px] uppercase tracking-wider text-[#5a6675]">
                        <th scope="col" className="p-2.5 text-left">Barang</th>
                        <th scope="col" className="p-2.5 text-left">Batch</th>
                        <th scope="col" className="p-2.5 text-right">Qty</th>
                        <th scope="col" className="p-2.5 text-right">HPP</th>
                        <th scope="col" className="p-2.5 text-right">Nilai</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.items.map((item) => (
                        <tr key={item.id} className="border-t border-[#e2e6ec] align-top">
                          <td className="p-2.5 text-xs">
                            <strong className="block text-[#182230]">{item.productName}</strong>
                            <span className="text-[#5a6675]">{item.sku}</span>
                            {item.note && <span className="mt-0.5 block italic text-[#5a6675]">{item.note}</span>}
                          </td>
                          <td className="p-2.5 text-xs tabular-nums text-[#5a6675]">
                            {item.batchNumber || '—'}
                            <span className="block">{item.expiryDate ? formatDate(item.expiryDate) : 'tanpa expiry'}</span>
                          </td>
                          <td className="p-2.5 text-right text-xs tabular-nums text-[#182230]">{item.qty}</td>
                          <td className="p-2.5 text-right text-xs tabular-nums text-[#5a6675]">{formatIDR(item.unitCost)}</td>
                          <td className="p-2.5 text-right text-xs tabular-nums text-[#182230]">{formatIDR(item.qty * item.unitCost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  page={detail.pagination.page}
                  pageSize={detailPageSize}
                  total={detail.pagination.total}
                  totalPages={detail.pagination.totalPages}
                  onPageChange={(next) => void openDetail(detail.id, next, detailPageSize)}
                  onPageSizeChange={(size) => {
                    setDetailPageSize(size);
                    void openDetail(detail.id, 1, size);
                  }}
                />
                <p className="m-0 text-right text-[13px] font-semibold tabular-nums text-[#182230]">
                  Total nilai: {formatIDR(detail.totalCost)}
                </p>
              </div>
              <DialogFooter className="flex-row flex-wrap justify-end gap-2 border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
                <button
                  type="button"
                  onClick={() => void printDetail(detail)}
                  disabled={printingDetail}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-[10px] border border-[#cbd2dc] bg-white px-4 text-[13px] font-semibold text-[#475569] hover:border-[#0f6d5f] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
                >
                  {printingDetail ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Printer className="h-4 w-4" aria-hidden="true" />
                  )}
                  Cetak
                </button>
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
                  <DialogTitle className="m-0 text-lg font-bold text-[#182230]">Batalkan barang keluar?</DialogTitle>
                </div>
                <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
                  {voidTarget.rows} batch ({voidTarget.totalQty} unit) akan dikembalikan ke stok dan dicatat
                  sebagai pembatalan di kartu stok.
                </DialogDescription>
                <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
                  Alasan pembatalan
                  <textarea
                    value={voidReason}
                    maxLength={500}
                    onChange={(event) => setVoidReason(event.target.value)}
                    placeholder="Misal: salah pilih batch"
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
                  {isVoiding ? 'Membatalkan…' : 'Batalkan barang keluar'}
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
