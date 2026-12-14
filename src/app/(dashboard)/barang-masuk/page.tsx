'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useForm, useFieldArray, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ScanBarcode, Info, CircleAlert, TriangleAlert, CircleCheck,
  Trash2, ChevronDown, ChevronUp, ReceiptText, History,
  AlertTriangle, Clock,
} from 'lucide-react';
import { cn } from '@/shared/utils';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/shared/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SearchableSelect } from '@/shared/components/ui/select';
import { NumericFormat } from 'react-number-format';
import { useDatabase } from '@/core/db/hooks';
import { apiFetch, decodeSessionRole, decodeSessionToken, getSessionToken } from '@/core/auth/client';
import { formatIDR } from '@/shared/utils';
import { toast } from 'sonner';
import { useSyncContext } from '@/core/sync/SyncContext';
import { inboundHeaderSchema, inboundLineSchema } from '@/features/inventory/schemas';
import { allocateReceiptCosts, roundMoney } from '@/features/inventory/receiving';
import { FieldError } from '@/shared/components/forms/FieldError';
import { fieldBorder } from '@/shared/components/forms/fieldBorder';
import { QuickAddOption } from '@/features/produk/QuickAddOption';

/** Sentinel so the "no supplier selected" option can live in the Radix Select. */
const NONE = '__none__';

interface SupplierOption {
  id: string;
  code: string;
  name: string;
}

// ─── Combined schema ───────────────────────────────────────────────────────────
const inboundFormSchema = inboundHeaderSchema.extend({
  lines: z.array(inboundLineSchema),
});
type InboundFormValues = z.infer<typeof inboundFormSchema>;

const blankReceipt = (): InboundFormValues => ({
  supplierId: '',
  invoice: '',
  date: new Date().toISOString().split('T')[0],
  warehouse: '',
  discount: 0,
  freight: 0,
  lines: [],
});

// ─── Display-only metadata not tracked by zod ─────────────────────────────────
interface ReceivingUnit {
  unitId: string;
  code: string;
  /** Base units per this unit (1 for the base unit). */
  factor: number;
  /** HPP per this unit from the product master. */
  unitCost: number;
}

interface LineMeta {
  productId: string;
  sku: string;
  name: string;
  baseUnitCode: string;
  units: ReceivingUnit[];
  perishable: boolean;
}


const TODAY = new Date();

// ─── Status badge — short, icon-led, never wraps ──────────────────────────────
function StatusBadge({ level, text }: { level: string; text: string }) {
  // Shorten long danger/warn texts for the badge; full text is in the issues panel
  const short =
    text.startsWith('Belum lengkap:') ? 'Belum lengkap' :
    text === 'Kedaluwarsa — perbarui tanggal' ? 'Kedaluwarsa' :
    text;

  const icon =
    level === 'danger' ? <AlertTriangle className="w-3 h-3 flex-none" /> :
    level === 'warn'   ? <Clock className="w-3 h-3 flex-none" /> :
    <CircleCheck className="w-3 h-3 flex-none" />;

  return (
    <span className={cn(
      'inline-flex items-center gap-1 shrink-0 px-2 py-1 rounded-full text-[11px] font-medium whitespace-nowrap',
      level === 'danger' ? 'bg-[#fbe8e5] text-[#a52b22]' :
      level === 'warn'   ? 'bg-[#fdf0da] text-[#8a5300]' :
                           'bg-[#e3f4e9] text-[#136b3f]',
    )}>
      {icon}
      {short}
    </span>
  );
}

export default function BarangMasukPage() {
  const db = useDatabase();
  const { triggerSync } = useSyncContext();
  const [isSaving, setIsSaving] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const currentBranchId =
    decodeSessionToken<{ branchId?: string }>(getSessionToken() ?? '')?.branchId ?? '';
  const requestIdRef = useRef(crypto.randomUUID());
  const [isOnline, setIsOnline] = useState(true);
  const [showMobileSummary, setShowMobileSummary] = useState(false);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  // ─── RHF ────────────────────────────────────────────────────────────────────
  const { register, handleSubmit, control, setError, setValue, reset, watch, formState: { errors } } =
    useForm<InboundFormValues>({
      resolver: zodResolver(inboundFormSchema),
      defaultValues: blankReceipt(),
    });

  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });

  useEffect(() => {
    setIsOwner(decodeSessionRole() === 'owner');
    if (currentBranchId) setValue('warehouse', currentBranchId);
  }, [currentBranchId, setValue]);

  const [linesMeta, setLinesMeta] = useState<LineMeta[]>([]);

  const [scanInput, setScanInput] = useState('');
  const [rowSeq, setRowSeq] = useState(1);
  const [showSaveDialog, setShowSaveDialog] = useState(false);

  const [warehouseOptions, setWarehouseOptions] = useState<{ value: string; label: string }[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [suppliersLoading, setSuppliersLoading] = useState(true);

  useEffect(() => {
    apiFetch('/api/branches')
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then((json: { data: Array<{ id: string; name: string }> }) => {
        setWarehouseOptions((json.data ?? []).map(b => ({ value: b.id, label: b.name })));
      })
      .catch(() => {
        setWarehouseOptions([]);
      });
  }, []);

  const loadSuppliers = useCallback(async () => {
    setSuppliersLoading(true);
    try {
      const res = await apiFetch('/api/suppliers?pageSize=200&sort=name');
      if (res.ok) {
        const json = (await res.json()) as { data?: SupplierOption[] };
        setSuppliers(json.data ?? []);
      }
    } catch {
      // keep the current list when the refresh fails
    } finally {
      setSuppliersLoading(false);
    }
  }, []);

  useEffect(() => { void loadSuppliers(); }, [loadSuppliers]);

  // ─── Derived totals ─────────────────────────────────────────────────────────
  const watchedLines = watch('lines') ?? [];
  const headerDiscount = Number(watch('discount')) || 0;
  const freightCost = Number(watch('freight')) || 0;
  const receiptCosts = allocateReceiptCosts(
    watchedLines.map((line, i) => {
      const meta = linesMeta[i];
      const unit = meta?.units.find(u => u.unitId === line?.unitId) ?? meta?.units[0];
      return {
        qty: Number(line?.qty) || 0,
        bonusQty: Number(line?.bonusQty) || 0,
        unitCost: Number(line?.cost) || 0,
        discount: Number(line?.discount) || 0,
        factor: unit?.factor ?? 1,
      };
    }),
    headerDiscount,
    freightCost,
  );
  const totalUnits  = receiptCosts.lines.reduce((sum, line) => sum + line.baseQty, 0);
  const totalCost   = roundMoney(
    receiptCosts.lines.reduce((sum, line) => sum + line.baseQty * line.baseUnitCost, 0),
  );

  // ─── Scan ────────────────────────────────────────────────────────────────────
  const fetchReceivingProduct = useCallback(async (productId: string): Promise<LineMeta | null> => {
    const res = await apiFetch(`/api/products/${productId}`);
    if (!res.ok) return null;

    const p = (await res.json()) as {
      id: string;
      sku: string;
      name: string;
      trackExpiry?: boolean;
      baseUnitId?: string | null;
      unitId?: string | null;
      baseCost?: number | string;
      baseUnit?: { id: string; code: string } | null;
      unitRef?: { id: string; code: string } | null;
      unitConversions?: Array<{
        unitId: string;
        conversionFactor: number;
        unitCost: number | string;
        unit: { id: string; code: string };
      }>;
    };

    const baseUnit = p.baseUnit ?? p.unitRef ?? null;
    const baseUnitId = p.baseUnitId ?? p.unitId ?? baseUnit?.id ?? null;
    if (!baseUnitId) return null;

    const baseCost = Number(p.baseCost ?? 0);
    const units: ReceivingUnit[] = [
      {
        unitId: baseUnitId,
        code: baseUnit?.code ?? 'SATUAN',
        factor: 1,
        unitCost: baseCost,
      },
      ...(p.unitConversions ?? []).map(c => ({
        unitId: c.unitId,
        code: c.unit.code,
        factor: c.conversionFactor,
        unitCost: Number(c.unitCost ?? 0),
      })),
    ];

    return {
      productId: p.id,
      sku: p.sku,
      name: p.name,
      baseUnitCode: baseUnit?.code ?? 'SATUAN',
      units,
      perishable: Boolean(p.trackExpiry),
    };
  }, []);

  const handleScan = useCallback(async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const sku = scanInput.trim();
    if (!sku) return;

    // Helper: add line from a product record
    const addLine = (product: LineMeta) => {
      const idx = linesMeta.findIndex(m => m.sku === product.sku);
      if (idx !== -1) {
        toast.info(`SKU ${product.sku} sudah ada di baris ${idx + 1}. Ubah qty langsung di baris.`);
        setScanInput('');
        return;
      }
      const baseUnit = product.units[0];
      append({
        unitId: baseUnit.unitId,
        qty: 1,
        bonusQty: 0,
        cost: baseUnit.unitCost,
        discount: 0,
        batch: `B${new Date().getFullYear()}-${String(rowSeq).padStart(3, '0')}`,
        expiry: '',
      });
      setLinesMeta(prev => [...prev, product]);
      setRowSeq(prev => prev + 1);
      setScanInput('');
    };

    // 1. Find the product locally first (fast, covers offline scanning)
    let productId: string | null = null;
    if (db) {
      try {
        const Q = await import('@nozbe/watermelondb').then(m => m.Q);
        const products = await db.collections.get('products').query(Q.where('sku', sku)).fetch();
        if (products.length > 0) {
          productId = (products[0] as any).id as string;
        }
      } catch (error){
        console.log('Error while fetching products from WatermelonDB: ', error)
      }
    }

    // 2. Fallback: query backend API (covers cases where WatermelonDB not yet synced)
    if (!productId) {
      try {
        const res = await apiFetch(`/api/products?search=${encodeURIComponent(sku)}&limit=10`);
        if (res.ok) {
          const json = await res.json() as { data: Array<{ id: string; sku: string }> };
          productId = (json.data ?? []).find(p => p.sku === sku)?.id ?? null;
        }
      } catch (error){
        console.log('Error while fetching products from API: ', error)
      }
    }

    if (!productId) {
      toast.error(
        <span>
          Produk tidak ditemukan.{' '}
          <a href="/produk" className="underline font-semibold">
            Tambahkan di Master Produk
          </a>
        </span>
      );
      setScanInput('');
      return;
    }

    const product = await fetchReceivingProduct(productId);
    if (!product) {
      toast.error('Gagal memuat HPP dan satuan produk. Periksa koneksi lalu coba lagi.');
      return;
    }
    addLine(product);
  }, [scanInput, linesMeta, rowSeq, append, db, fetchReceivingProduct]);

  // ─── Remove ──────────────────────────────────────────────────────────────────
  const handleRemoveLine = useCallback((index: number) => {
    remove(index);
    setLinesMeta(prev => prev.filter((_, i) => i !== index));
  }, [remove]);

  // ─── Line status ─────────────────────────────────────────────────────────────
  const getLineStatus = (index: number) => {
    const line = watchedLines[index];
    const meta = linesMeta[index];
    if (!line || !meta) return { level: 'ok', text: 'Siap disimpan' };
    const missing: string[] = [];
    if (!line.unitId) missing.push('satuan');
    if ((Number(line.qty)  || 0) <= 0) missing.push('qty');
    if ((Number(line.cost) || 0) <= 0) missing.push('HPP');
    if (!String(line.batch ?? '').trim()) missing.push('no. batch');
    if (meta.perishable && !line.expiry) missing.push('kedaluwarsa');
    const expired = line.expiry ? new Date(line.expiry + 'T00:00:00') <= TODAY : false;
    if (missing.length > 0) return { level: 'danger', text: `Belum lengkap: ${missing.join(', ')}` };
    if (expired) return { level: 'danger', text: 'Kedaluwarsa — perbarui tanggal' };
    if ((Number(line.discount) || 0) > (Number(line.qty) || 0) * (Number(line.cost) || 0)) {
      return { level: 'danger', text: 'Diskon item melebihi subtotal' };
    }
    if (meta.perishable) return { level: 'warn', text: 'Perishable · FEFO' };
    return { level: 'ok', text: 'Siap disimpan' };
  };

  // ─── Issues ──────────────────────────────────────────────────────────────────
  const issues: { level: string; text: string }[] = [];
  if (fields.length === 0) issues.push({ level: 'warn', text: 'Belum ada baris penerimaan. Pindai SKU untuk menambah baris.' });
  const incompleteCount = fields.filter((_, i) => getLineStatus(i).level === 'danger').length;
  if (incompleteCount > 0) issues.push({ level: 'danger', text: `${incompleteCount} baris belum lengkap. Lengkapi satuan, batch, kedaluwarsa, qty dan HPP.` });
  const soonExpiringCount = watchedLines.filter(l => {
    if (!l?.expiry) return false;
    return (new Date(l.expiry + 'T00:00:00').getTime() - TODAY.getTime()) / 86400000 <= 30;
  }).length;
  if (soonExpiringCount > 0) issues.push({ level: 'warn', text: `${soonExpiringCount} batch kedaluwarsa ≤30 hari.` });
  if (issues.length === 0 && fields.length > 0) issues.push({ level: 'ok', text: 'Semua baris lengkap dan siap disimpan.' });

  // ─── Save ────────────────────────────────────────────────────────────────────
  const onSave = handleSubmit(async (data) => {
    let hasError = false;
    if ((Number(data.discount) || 0) > receiptCosts.grossNet) {
      setError('discount', {
        type: 'manual',
        message: 'Diskon faktur melebihi subtotal pembelian',
      });
      hasError = true;
    }
    data.lines.forEach((line, i) => {
      if ((Number(line.discount) || 0) > (Number(line.qty) || 0) * (Number(line.cost) || 0)) {
        setError(`lines.${i}.discount`, {
          type: 'manual',
          message: 'Diskon item melebihi subtotal baris',
        });
        hasError = true;
      }
      if (linesMeta[i]?.perishable && !line.expiry) {
        setError(`lines.${i}.expiry`, { type: 'manual', message: 'Kedaluwarsa wajib diisi untuk produk perishable' });
        hasError = true;
      }
    });
    if (hasError) return;
    if (!isOnline) { toast.error('Penerimaan barang membutuhkan koneksi internet.'); return; }
    setShowSaveDialog(true);
  });

  const handleConfirmSave = async () => {
    const data = watch();
    setIsSaving(true);
    try {
      const payload = {
        requestId: requestIdRef.current,
        invoiceNumber: data.invoice,
        supplierId: data.supplierId,
        branchId: data.warehouse,
        receivedDate: data.date,
        discountAmount: data.discount,
        freightCost: data.freight,
        items: data.lines.map((line, i) => ({
          productId: linesMeta[i]?.productId ?? '',
          unitId: line.unitId,
          qty: line.qty,
          bonusQty: line.bonusQty,
          unitCost: line.cost,
          discount: line.discount,
          batchNumber: line.batch,
          expiryDate: line.expiry || null,
        })),
      };
      const res = await apiFetch('/api/inbound', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Gagal menyimpan');
      toast.success('Penerimaan barang berhasil disimpan.');
      triggerSync();
      setShowSaveDialog(false);
      reset(blankReceipt());
      setValue('warehouse', currentBranchId);
      setLinesMeta([]);
      setScanInput('');
      requestIdRef.current = crypto.randomUUID();
    } catch (err: unknown) {
      toast.error((err instanceof Error ? err.message : null) || 'Terjadi kesalahan. Coba lagi.');
    } finally {
      setIsSaving(false);
    }
  };

  // ─── Sidebar content (desktop + mobile drawer) ───────────────────────────────
  const SidebarContent = () => (
    <>
      <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
        <div className="p-4 border-b border-[#e2e6ec]">
          <h2 className="m-0 text-[15px] font-semibold">Ringkasan biaya</h2>
        </div>
        <div className="p-4">
          <ul className="grid gap-2.5 list-none m-0 p-0 text-sm">
            <li className="flex items-baseline justify-between gap-2 text-[#5a6675]">
              <span>Total unit dasar</span>
              <strong className="text-[#182230] tabular-nums">{totalUnits}</strong>
            </li>
            <li className="flex items-baseline justify-between gap-2 text-[#5a6675]">
              <span>Subtotal</span>
              <strong className="text-[#182230] tabular-nums">{formatIDR(receiptCosts.grossNet)}</strong>
            </li>
            <li className="flex items-baseline justify-between gap-2 text-[#5a6675]">
              <span>Diskon faktur</span>
              <strong className="text-[#182230] tabular-nums">− {formatIDR(headerDiscount)}</strong>
            </li>
            <li className="flex items-baseline justify-between gap-2 text-[#5a6675]">
              <span>Ongkos kirim</span>
              <strong className="text-[#182230] tabular-nums">+ {formatIDR(freightCost)}</strong>
            </li>
            <li className="pt-3 border-t border-[#e2e6ec] flex items-baseline justify-between gap-2 text-[15px] font-bold text-[#182230]">
              <span>Total HPP</span>
              <strong className="text-lg tabular-nums">{formatIDR(totalCost)}</strong>
            </li>
          </ul>
        </div>
      </section>

      <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
        <div className="flex items-center justify-between gap-3 p-4 border-b border-[#e2e6ec]">
          <h2 className="m-0 text-[15px] font-semibold">Pemeriksaan</h2>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#e8eef7] text-[#12507f]">{issues.length}</span>
        </div>
        <div className="p-4">
          <ul className="grid gap-2 list-none m-0 p-0">
            {issues.map((issue, i) => (
              <li key={i} className={cn(
                'flex gap-2 p-3 rounded-[10px] text-xs leading-snug',
                issue.level === 'danger' ? 'bg-[#fbe8e5] text-[#a52b22]' :
                issue.level === 'warn'   ? 'bg-[#fdf0da] text-[#8a5300]' :
                                           'bg-[#e3f4e9] text-[#136b3f]',
              )}>
                {issue.level === 'danger' ? <CircleAlert className="w-4 h-4 flex-none mt-px" /> :
                 issue.level === 'warn'   ? <TriangleAlert className="w-4 h-4 flex-none mt-px" /> :
                                            <CircleCheck className="w-4 h-4 flex-none mt-px" />}
                <span>{issue.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="flex gap-2 p-3 rounded-[10px] bg-[#e8eef7] text-[#12507f] text-xs leading-snug">
        <Info className="w-4 h-4 flex-none mt-px shrink-0" />
        <span>Simpan menambah stok. HPP bersih dipakai untuk menghitung laba saat barang terjual.</span>
      </div>
    </>
  );

  // ─── Input class helper ──────────────────────────────────────────────────────
  const inputCls = (hasErr: boolean, extra = '') =>
    cn('w-full min-h-[44px] px-3 text-[15px] border rounded-[10px] bg-white focus:outline-none focus:border-[#0f6d5f] focus:ring-2 focus:ring-[#0f6d5f]/10', fieldBorder(hasErr, 'border-[#cbd2dc]'), extra);

  const fieldInputCls = (hasErr: boolean) =>
    cn('w-full min-h-[44px] px-3 text-[14px] tabular-nums border rounded-[10px] bg-white focus:outline-none focus:border-[#0f6d5f] focus:ring-2 focus:ring-[#0f6d5f]/10', fieldBorder(hasErr, 'border-[#cbd2dc]'));

  // ─── Render ──────────────────────────────────────────────────────────────────
  return (
    <>
      {/*
       * Layout:
       *   < xl  (< 1280px): single column, sticky bottom action bar
       *   ≥ xl  (≥ 1280px): two-column — main content + fixed-width sidebar
       *
       * The sidebar was previously shown at ≥ 900px which collided with the
       * RetailShell sidebar (also 900px breakpoint), causing overflow/wrap.
       * Moving it to xl (1280px) gives the layout enough room.
       */}
      <div className="xl:grid xl:grid-cols-[1fr_288px] xl:gap-6 xl:items-start pb-28 xl:pb-0">

        {/* ── Main column ─────────────────────────────────────────────────────── */}
        <div className="grid gap-5 min-w-0">

          {/* ── History link ─────────────────────────────────────────────────── */}
          <div className="flex justify-end">
            <Link
              href="/barang-masuk/riwayat"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[#e2e6ec] bg-white px-3 text-[13px] font-medium text-[#5a6675] transition-colors hover:border-[#0f6d5f] hover:text-[#0f6d5f]"
            >
              <History className="h-4 w-4" />
              Riwayat penerimaan
            </Link>
          </div>

          {/* ── Stats strip — live session counters ─────────────────────────── */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 border border-[#e2e6ec] rounded-[10px] bg-white">
              <span className="text-xs text-[#5a6675]">Baris</span>
              <p className="m-0 mt-0.5 text-[18px] font-bold tabular-nums leading-tight">{fields.length}</p>
              <span className="text-xs text-[#5a6675]">{totalUnits} unit</span>
            </div>
            <div className="p-4 border border-[#e2e6ec] rounded-[10px] bg-white">
              <span className="text-xs text-[#5a6675]">Total HPP</span>
              <p className="m-0 mt-0.5 text-[18px] font-bold tabular-nums leading-tight">{formatIDR(totalCost)}</p>
              <span className="text-xs text-[#5a6675]">COGS FEFO</span>
            </div>
            <div className="hidden sm:block p-4 border border-[#e2e6ec] rounded-[10px] bg-white">
              <span className="text-xs text-[#5a6675]">Supplier</span>
              <p className="m-0 mt-0.5 text-[15px] font-bold truncate leading-tight">{suppliers.find(s => s.id === watch('supplierId'))?.name || <span className="text-[#8a94a3] font-normal">—</span>}</p>
              <span className="text-xs text-[#5a6675]">Dari form</span>
            </div>
            <div className="hidden sm:block p-4 border border-[#e2e6ec] rounded-[10px] bg-white">
              <span className="text-xs text-[#5a6675]">Gudang tujuan</span>
              <p className="m-0 mt-0.5 text-[15px] font-bold truncate leading-tight">{warehouseOptions.find(o => o.value === watch('warehouse'))?.label || <span className="text-[#8a94a3] font-normal">—</span>}</p>
              <span className="text-xs text-[#5a6675]">Dari form</span>
            </div>
          </section>

          {/* ── Document details ────────────────────────────────────────────── */}
          <section className="bg-white border border-[#e2e6ec] rounded-[14px] min-w-0">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#e2e6ec]">
              <h2 className="m-0 text-[15px] font-semibold">Detail dokumen</h2>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#e8eef7] text-[#12507f]">
                Batch &amp; kedaluwarsa wajib
              </span>
            </div>
            {/* 1-col mobile → 2-col sm → 4-col lg */}
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <div className="grid gap-1.5">
                  <label htmlFor="supplier" className="text-xs font-medium text-[#5a6675]">Supplier</label>
                  <Controller
                    name="supplierId"
                    control={control}
                    render={({ field }) => (
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <SearchableSelect
                            id="supplier"
                            value={field.value || NONE}
                            onValueChange={v => field.onChange(v === NONE ? '' : v)}
                            options={[
                              {
                                value: NONE,
                                label: suppliersLoading ? 'Memuat supplier…' : '-- Pilih Supplier --',
                              },
                              ...suppliers.map(s => ({ value: s.id, label: s.name })),
                            ]}
                            searchPlaceholder="Cari supplier…"
                            emptyMessage="Supplier tidak ditemukan."
                            disabled={suppliersLoading}
                            ariaLabel="Supplier"
                            className={inputCls(!!errors.supplierId)}
                          />
                        </div>
                        <QuickAddOption
                          kind="supplier"
                          onCreated={option => {
                            setSuppliers(prev =>
                              prev.some(s => s.id === option.id)
                                ? prev
                                : [...prev, {
                                    id: option.id,
                                    code: option.code ?? '',
                                    name: option.name ?? '',
                                  }],
                            );
                            field.onChange(option.id);
                            void loadSuppliers();
                          }}
                        />
                      </div>
                    )}
                  />
                </div>
                <FieldError>{errors.supplierId?.message}</FieldError>
              </div>
              <div>
                <div className="grid gap-1.5">
                  <label htmlFor="invoice" className="text-xs font-medium text-[#5a6675]">Nomor faktur</label>
                  <input id="invoice" type="text" {...register('invoice')} className={inputCls(!!errors.invoice)} />
                </div>
                <FieldError>{errors.invoice?.message}</FieldError>
              </div>
              <div>
                <div className="grid gap-1.5">
                  <label htmlFor="date" className="text-xs font-medium text-[#5a6675]">Tanggal terima</label>
                  <input id="date" type="date" {...register('date')} className={inputCls(!!errors.date)} />
                </div>
                <FieldError>{errors.date?.message}</FieldError>
              </div>
              <div>
                <div className="grid gap-1.5">
                  <label htmlFor="warehouse" className="text-xs font-medium text-[#5a6675]">Gudang tujuan</label>
                  <Controller
                    name="warehouse"
                    control={control}
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange} disabled={!isOwner}>
                        <SelectTrigger id="warehouse" className={inputCls(!!errors.warehouse)}>
                          <SelectValue placeholder="Pilih gudang…" />
                        </SelectTrigger>
                        <SelectContent>
                          {warehouseOptions.map(o => (
                            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                {!isOwner && (
                  <p className="m-0 mt-1 text-[11px] text-[#5a6675]">
                    Admin hanya dapat menerima barang ke cabangnya sendiri.
                  </p>
                )}
                <FieldError>{errors.warehouse?.message}</FieldError>
              </div>
              <div>
                <div className="grid gap-1.5">
                  <label htmlFor="discount" className="text-xs font-medium text-[#5a6675]">Diskon faktur (Rp)</label>
                  <Controller
                    name="discount"
                    control={control}
                    render={({ field }) => (
                      <NumericFormat
                        id="discount"
                        value={field.value || ''}
                        onValueChange={({ floatValue }) => field.onChange(floatValue ?? 0)}
                        thousandSeparator="."
                        decimalSeparator=","
                        prefix="Rp"
                        allowNegative={false}
                        placeholder="Rp0"
                        inputMode="numeric"
                        className={inputCls(!!errors.discount)}
                      />
                    )}
                  />
                </div>
                <FieldError>{errors.discount?.message}</FieldError>
              </div>
              <div>
                <div className="grid gap-1.5">
                  <label htmlFor="freight" className="text-xs font-medium text-[#5a6675]">Ongkos kirim</label>
                  <Controller
                    name="freight"
                    control={control}
                    render={({ field }) => (
                      <NumericFormat
                        id="freight"
                        value={field.value || ''}
                        onValueChange={({ floatValue }) => field.onChange(floatValue ?? 0)}
                        thousandSeparator="."
                        decimalSeparator=","
                        prefix="Rp"
                        allowNegative={false}
                        placeholder="Rp0"
                        inputMode="numeric"
                        className={inputCls(!!errors.freight)}
                      />
                    )}
                  />
                </div>
                <FieldError>{errors.freight?.message}</FieldError>
              </div>
            </div>
          </section>

          {/* ── Receiving lines ─────────────────────────────────────────────── */}
          <section className="bg-white border border-[#e2e6ec] rounded-[14px] min-w-0">
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#e2e6ec]">
              <h2 className="m-0 text-[15px] font-semibold">Baris penerimaan</h2>
              {fields.length > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#e8eef7] text-[#12507f] tabular-nums">
                  {fields.length} baris
                </span>
              )}
            </div>

            <div className="p-4 grid gap-4 min-w-0">
              {/* ── Scan input — primary action, leads the section ── */}
              <div className="grid gap-1.5">
                <label htmlFor="scan-input" className="text-xs font-medium text-[#5a6675]">
                  Pindai atau ketik SKU
                </label>
                <div className="relative">
                  <ScanBarcode className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8a94a3]" />
                  <input
                    id="scan-input"
                    type="search"
                    value={scanInput}
                    onChange={e => setScanInput(e.target.value)}
                    onKeyDown={handleScan}
                    placeholder="Ketik atau pindai barcode, lalu Enter…"
                    className="w-full min-h-[44px] pl-9 pr-3 text-[15px] border border-[#cbd2dc] rounded-[10px] bg-white focus:outline-none focus:border-[#0f6d5f] focus:ring-2 focus:ring-[#0f6d5f]/10"
                  />
                </div>
              </div>

              {/* ── Empty state ── */}
              {fields.length === 0 && (
                <div className="flex flex-col items-center gap-2 py-10 text-center">
                  <div className="grid place-items-center w-12 h-12 rounded-full bg-[#f2f4f7] text-[#8a94a3]">
                    <ScanBarcode className="w-5 h-5" />
                  </div>
                  <p className="m-0 text-[14px] font-medium text-[#182230]">Belum ada barang</p>
                  <p className="m-0 text-xs text-[#8a94a3] max-w-[240px]">
                    Pindai atau ketik SKU di atas lalu tekan Enter untuk menambah baris.
                  </p>
                </div>
              )}

              {/* ── Line cards ── */}
              {fields.length > 0 && (
                <ul className="grid gap-3 list-none m-0 p-0 min-w-0">
                  {fields.map((field, index) => {
                    const status     = getLineStatus(index);
                    const meta       = linesMeta[index];
                    const watched    = watchedLines[index];
                    const selectedUnit = meta?.units.find(u => u.unitId === watched?.unitId) ?? meta?.units[0];
                    const factor     = selectedUnit?.factor ?? 1;
                    const costLine   = receiptCosts.lines[index];
                    const bonusBase  = (Number(watched?.bonusQty) || 0) * factor;
                    const lineErrors = errors.lines?.[index];
                    const isDanger   = status.level === 'danger';

                    return (
                      <li
                        key={field.id}
                        className={cn(
                          'grid gap-3 p-4 border rounded-[14px] min-w-0',
                          isDanger ? 'border-[#e8b4ae] bg-[#fff9f8]' : 'border-[#e2e6ec] bg-[#f7f8fa]',
                        )}
                      >
                        {/* ── Identity + status + delete ── */}
                        <div className="flex items-start justify-between gap-3 min-w-0">
                          <div className="min-w-0 flex-1">
                            <p className="m-0 text-[15px] font-semibold leading-tight truncate">{meta?.name ?? '—'}</p>
                            <p className="m-0 mt-0.5 text-xs text-[#5a6675] font-mono">{meta?.sku}{meta ? ' · ' + meta.baseUnitCode : ''}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <StatusBadge level={status.level} text={status.text} />
                            <button
                              type="button"
                              onClick={() => handleRemoveLine(index)}
                              className="grid place-items-center w-8 h-8 text-[#a52b22] hover:bg-[#fbe8e5] rounded-[8px] cursor-pointer transition-colors"
                              aria-label={`Hapus ${meta?.name ?? 'baris'}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* ── Inputs: 2-col on all widths inside the card ── */}
                        <div className="grid grid-cols-2 gap-3">
                          <div className="grid gap-1">
                            <label className="text-xs font-medium text-[#5a6675]" htmlFor={`qty-${field.id}`}>Qty</label>
                            <input
                              id={`qty-${field.id}`}
                              type="number"
                              min={1}
                              {...register(`lines.${index}.qty`)}
                              className={fieldInputCls(!!lineErrors?.qty)}
                            />
                            <FieldError>{lineErrors?.qty?.message}</FieldError>
                          </div>
                          <div className="grid gap-1">
                            <label className="text-xs font-medium text-[#5a6675]" htmlFor={`unit-${field.id}`}>Satuan</label>
                            <Controller
                              name={`lines.${index}.unitId`}
                              control={control}
                              render={({ field: unitField }) => (
                                <Select
                                  value={unitField.value}
                                  onValueChange={value => {
                                    const next = meta?.units.find(u => u.unitId === value);
                                    unitField.onChange(value);
                                    if (next) {
                                      setValue(`lines.${index}.cost`, next.unitCost, { shouldValidate: false });
                                    }
                                  }}
                                >
                                  <SelectTrigger id={`unit-${field.id}`} className={fieldInputCls(!!lineErrors?.unitId)}>
                                    <SelectValue placeholder="Pilih satuan…" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {meta?.units.map(u => (
                                      <SelectItem key={u.unitId} value={u.unitId}>
                                        {u.code}{u.factor > 1 ? ` (${u.factor} ${meta.baseUnitCode})` : ''}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              )}
                            />
                            <FieldError>{lineErrors?.unitId?.message}</FieldError>
                          </div>
                          <div className="grid gap-1">
                            <label className="text-xs font-medium text-[#5a6675]" htmlFor={`cost-${field.id}`}>
                              HPP / {selectedUnit?.code ?? 'unit'}
                            </label>
                            <Controller
                              name={`lines.${index}.cost`}
                              control={control}
                              render={({ field: costField }) => (
                                <NumericFormat
                                  id={`cost-${field.id}`}
                                  value={costField.value || ''}
                                  onValueChange={({ floatValue }) => costField.onChange(floatValue ?? 0)}
                                  thousandSeparator="."
                                  decimalSeparator=","
                                  prefix="Rp"
                                  allowNegative={false}
                                  placeholder="Rp0"
                                  inputMode="numeric"
                                  className={fieldInputCls(!!lineErrors?.cost)}
                                />
                              )}
                            />
                            <FieldError>{lineErrors?.cost?.message}</FieldError>
                          </div>
                          <div className="grid gap-1">
                            <label className="text-xs font-medium text-[#5a6675]" htmlFor={`batch-${field.id}`}>No. batch</label>
                            <input
                              id={`batch-${field.id}`}
                              type="text"
                              {...register(`lines.${index}.batch`)}
                              className={cn('w-full min-h-[44px] px-3 text-[14px] border rounded-[10px] bg-white focus:outline-none focus:border-[#0f6d5f] focus:ring-2 focus:ring-[#0f6d5f]/10', fieldBorder(!!lineErrors?.batch, 'border-[#cbd2dc]'))}
                            />
                            <FieldError>{lineErrors?.batch?.message}</FieldError>
                          </div>
                          <div className="grid gap-1">
                            <label className="text-xs font-medium text-[#5a6675]" htmlFor={`bonus-${field.id}`}>Bonus (qty)</label>
                            <input
                              id={`bonus-${field.id}`}
                              type="number"
                              min={0}
                              {...register(`lines.${index}.bonusQty`)}
                              className={fieldInputCls(!!lineErrors?.bonusQty)}
                            />
                            <FieldError>{lineErrors?.bonusQty?.message}</FieldError>
                          </div>
                          <div className="grid gap-1">
                            <label className="text-xs font-medium text-[#5a6675]" htmlFor={`discount-${field.id}`}>Diskon item (Rp)</label>
                            <Controller
                              name={`lines.${index}.discount`}
                              control={control}
                              render={({ field: discountField }) => (
                                <NumericFormat
                                  id={`discount-${field.id}`}
                                  value={discountField.value || ''}
                                  onValueChange={({ floatValue }) => discountField.onChange(floatValue ?? 0)}
                                  thousandSeparator="."
                                  decimalSeparator=","
                                  prefix="Rp"
                                  allowNegative={false}
                                  placeholder="Rp0"
                                  inputMode="numeric"
                                  className={fieldInputCls(!!lineErrors?.discount)}
                                />
                              )}
                            />
                            <FieldError>{lineErrors?.discount?.message}</FieldError>
                          </div>
                        </div>
                        {/* ── Expiry — full width ── */}
                        <div className="grid gap-1">
                          <label className="text-xs font-medium text-[#5a6675]" htmlFor={`expiry-${field.id}`}>
                            Tanggal kedaluwarsa
                            {meta?.perishable
                              ? <span className="ml-1 text-[#a52b22]">*</span>
                              : <span className="ml-1 text-[#8a94a3]">(opsional)</span>
                            }
                          </label>
                          <input
                            id={`expiry-${field.id}`}
                            type="date"
                            {...register(`lines.${index}.expiry`)}
                            className={cn('w-full min-h-[44px] px-3 text-[15px] border rounded-[10px] bg-white focus:outline-none focus:border-[#0f6d5f] focus:ring-2 focus:ring-[#0f6d5f]/10', fieldBorder(!!lineErrors?.expiry, 'border-[#cbd2dc]'))}
                          />
                          <FieldError>{lineErrors?.expiry?.message}</FieldError>
                        </div>

                        {/* ── Derived totals strip ── */}
                        <div className="rounded-[10px] overflow-hidden border border-[#e2e6ec] bg-[#e2e6ec]">
                          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white text-[13px]">
                            <span className="text-[#5a6675]">Stok masuk</span>
                            <strong className="tabular-nums text-[#182230]">
                              {costLine?.baseQty ?? 0} {meta?.baseUnitCode ?? ''}
                              {bonusBase > 0 ? ` · bonus ${bonusBase}` : ''}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white text-[13px]">
                            <span className="text-[#5a6675]">
                              HPP bersih / {meta?.baseUnitCode ?? 'satuan dasar'}
                            </span>
                            <strong className="tabular-nums text-[#182230]">
                              {formatIDR(costLine?.baseUnitCost ?? 0)}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white text-[13px]">
                            <span className="text-[#5a6675]">Subtotal bersih</span>
                            <strong className="tabular-nums text-[#182230]">
                              {formatIDR((costLine?.baseQty ?? 0) * (costLine?.baseUnitCost ?? 0))}
                            </strong>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>

        {/* ── Sidebar — only at xl (≥ 1280px) ────────────────────────────────── */}
        <aside className="hidden xl:grid gap-4 content-start sticky top-[76px]">
          <SidebarContent />
          <button
            type="button"
            onClick={() => void onSave()}
            disabled={fields.length === 0 || incompleteCount > 0}
            className="min-h-[44px] w-full px-4 text-[13px] font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:bg-[#0b564a] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed transition-colors"
          >
            Simpan penerimaan
          </button>
        </aside>
      </div>

      {/* ── Bottom action bar — below xl ─────────────────────────────────────── */}
      <div className="xl:hidden fixed bottom-0 left-0 min-[900px]:left-[248px] right-0 z-30">
        {showMobileSummary && (
          <div className="bg-white border-t border-[#e2e6ec] max-h-[60vh] overflow-y-auto">
            <div className="p-4 grid gap-4">
              <SidebarContent />
            </div>
          </div>
        )}
        <div className="bg-white border-t border-[#e2e6ec] px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowMobileSummary(v => !v)}
            className="flex-1 flex items-center justify-between gap-2 min-h-[44px] px-3 border border-[#e2e6ec] rounded-[10px] bg-[#f7f8fa] text-left"
            aria-expanded={showMobileSummary}
            aria-label="Ringkasan biaya"
          >
            <div className="flex items-center gap-2 min-w-0">
              <ReceiptText className="w-4 h-4 flex-none text-[#5a6675]" />
              <div className="min-w-0">
                <p className="m-0 text-xs text-[#5a6675]">{fields.length} baris · {totalUnits} unit</p>
                <p className="m-0 text-[13px] font-semibold tabular-nums text-[#182230]">
                  {formatIDR(totalCost)}
                </p>
                {incompleteCount > 0 && (
                  <span className="text-xs font-normal text-[#a52b22]">{incompleteCount} belum lengkap</span>
                )}
              </div>
            </div>
            {showMobileSummary
              ? <ChevronDown className="w-4 h-4 flex-none text-[#5a6675]" />
              : <ChevronUp   className="w-4 h-4 flex-none text-[#5a6675]" />
            }
          </button>
          <button
            type="button"
            onClick={() => void onSave()}
            disabled={fields.length === 0 || incompleteCount > 0}
            className="flex-none min-h-[44px] px-5 text-[13px] font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:bg-[#0b564a] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap transition-colors"
          >
            Simpan
          </button>
        </div>
      </div>

      {/* ── Save confirmation dialog ─────────────────────────────────────────── */}
      <Dialog open={showSaveDialog} onOpenChange={setShowSaveDialog}>
        <DialogContent className="w-[min(520px,92vw)] max-w-none gap-0 p-0 bg-white border border-[#e2e6ec] rounded-[14px] shadow-none">
          <div className="p-5 grid gap-3">
            <DialogTitle className="m-0 text-lg font-bold">Konfirmasi penerimaan barang</DialogTitle>
            <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
              Data akan disimpan dan dikirim ke cloud saat koneksi tersedia.
            </DialogDescription>
            <ul className="grid gap-2 list-none m-0 p-0 text-[13px]">
              {[
                { label: 'Baris barang',   value: `${fields.length} SKU` },
                { label: 'Total unit',     value: `${totalUnits} unit` },
                { label: 'Total HPP masuk', value: formatIDR(totalCost) },
              ].map(({ label, value }) => (
                <li key={label} className="flex items-baseline justify-between gap-2 p-3 border border-[#e2e6ec] rounded-[10px] bg-[#f7f8fa]">
                  <span className="text-[#5a6675]">{label}</span>
                  <strong className="text-[#182230] tabular-nums">{value}</strong>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex justify-end gap-2 p-4 border-t border-[#e2e6ec] bg-[#f7f8fa]">
            <button
              type="button"
              onClick={() => setShowSaveDialog(false)}
              className="min-h-[42px] px-4 text-[13px] font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#a52b22] cursor-pointer transition-colors"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleConfirmSave}
              disabled={isSaving}
              className="min-h-[42px] px-4 text-[13px] font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:bg-[#0b564a] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed transition-colors"
            >
              {isSaving ? 'Menyimpan…' : 'Konfirmasi simpan'}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
