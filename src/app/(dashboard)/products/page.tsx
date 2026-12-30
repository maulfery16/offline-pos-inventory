'use client';
import { useEffect, useState, useCallback, useRef, startTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  Pencil,
  PlusCircle,
  Loader2,
  Search,
  X,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  Upload,
  Download,
  Printer,
  SlidersHorizontal,
} from 'lucide-react';
import JsBarcode from 'jsbarcode';
import { apiFetch } from '@/core/auth/client';
import { formatIDR } from '@/shared/utils';
import { useAuthPayload } from '@/core/auth/useAuthPayload';
import { useRequireAuth } from '@/core/auth/useRequireAuth';
import { cn } from '@/shared/utils/index';
import { ITEM_TYPE_LABELS, type ItemType } from '@/shared/constants/itemType';
import { PRICE_SCHEME_LABELS, type PriceScheme } from '@/shared/constants/priceScheme';
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from '@/shared/components/ui/table';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/shared/components/ui/select';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  DEFAULT_PRODUCT_FILTERS,
  PRODUCT_STATUS_LABELS,
  ProductFilterFields,
  type ProductFilterValues,
  type ProductSortDir,
  type ProductSortField,
  type ProductStatusFilter,
} from '@/features/products/ProductFilterFields';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/components/ui/alert-dialog';
import { Badge } from '@/shared/components/ui/badge';
interface Product {
  id: string;
  name: string;
  sku: string;
  itemType: string;
  barcode: string | null;
  baseBarcode?: string | null;
  unit?: string | null;
  unitRef?: { code: string; name: string | null } | null;
  categoryRef?: { id: string; name: string } | null;
  brandRef?: { id: string; name: string } | null;
  defaultPrice: number;
  priceScheme?: string;
  quickOrder?: number | null;
  deletedAt: string | null;
}
function SortIcon({
  field,
  sortField,
  sortDir,
}: {
  field: ProductSortField;
  sortField: ProductSortField;
  sortDir: ProductSortDir;
}) {
  if (sortField !== field)
    return <ChevronsUpDown className="ml-1 inline h-3 w-3 flex-none text-[#8a94a3]" />;
  return sortDir === 'asc' ? (
    <ChevronUp className="ml-1 inline h-3 w-3 flex-none text-[#182230]" />
  ) : (
    <ChevronDown className="ml-1 inline h-3 w-3 flex-none text-[#182230]" />
  );
}

function SortableHead({
  field,
  label,
  sortField,
  sortDir,
  onSort,
}: {
  field: ProductSortField;
  label: string;
  sortField: ProductSortField;
  sortDir: ProductSortDir;
  onSort: (_field: ProductSortField) => void;
}) {
  return (
    <TableHead
      aria-sort={
        sortField === field ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'
      }
      className="whitespace-nowrap text-[12px] text-[#5a6675]"
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className="inline-flex items-center rounded-[6px] font-medium text-inherit transition-colors hover:text-[#0f6d5f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]/30"
      >
        {label} <SortIcon field={field} sortField={sortField} sortDir={sortDir} />
      </button>
    </TableHead>
  );
}

export default function ProductsPage() {
  const auth = useAuthPayload();
  useRequireAuth(['admin']);
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [deactivateTarget, setDeactivateTarget] = useState<Product | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ProductStatusFilter>('active');
  const [itemType, setItemType] = useState('');
  const [unitId, setUnitId] = useState('');
  const [unitLabel, setUnitLabel] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [categoryLabel, setCategoryLabel] = useState('');
  const [brandId, setBrandId] = useState('');
  const [brandLabel, setBrandLabel] = useState('');
  const [sortField, setSortField] = useState<ProductSortField>('name');
  const [sortDir, setSortDir] = useState<ProductSortDir>('asc');
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<ProductFilterValues>(DEFAULT_PRODUCT_FILTERS);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const filterPopoverRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(10);
  const [pagination, setPagination] = useState<{
    total: number;
    totalPages: number;
    limit: number;
  }>({ total: 0, totalPages: 1, limit: 10 });
  const [csvImporting, setCsvImporting] = useState(false);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const [importErrors, setImportErrors] = useState<
    Array<{ row: number; itemCode: string; reason: string }>
  >([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    startTransition(() => setPage(1));
  }, [sortField, sortDir, statusFilter, itemType, unitId, categoryId, brandId]);
  const fetchProducts = useCallback(async (pageToFetch: number = page) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(pageToFetch),
        limit: String(pageSize),
        status: statusFilter,
        search: debouncedSearch,
        sort: sortField,
        order: sortDir,
      });
      if (itemType) qs.set('itemType', itemType);
      if (unitId) qs.set('unitId', unitId);
      if (categoryId) qs.set('categoryId', categoryId);
      if (brandId) qs.set('brandId', brandId);
      const res = await apiFetch(`/api/products?${qs.toString()}`);
      if (!res.ok) throw new Error('Gagal memuat produk');
      const json = (await res.json()) as {
        data: Product[];
        pagination: { total: number; totalPages: number; limit: number };
      };
      setProducts(json.data ?? []);
      setPagination(json.pagination ?? { total: 0, totalPages: 1, limit: pageSize });
      // A mutation can empty the last page; step back instead of stranding the user.
      if (pageToFetch > 1 && (json.data ?? []).length === 0) setPage(1);
    } catch {
      toast.error('Gagal memuat daftar produk');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debouncedSearch, statusFilter, sortField, sortDir, itemType, unitId, categoryId, brandId]);
  useEffect(() => {
    startTransition(() => {
      void fetchProducts();
    });
  }, [fetchProducts]);

  useEffect(() => {
    if (!filterPopoverOpen) return;
    filterPopoverRef.current?.focus();
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target) return;
      if (filterPopoverRef.current?.contains(target)) return;
      if (filterButtonRef.current?.contains(target)) return;
      if (target.closest('[data-radix-popper-content-wrapper]')) return;
      setFilterPopoverOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('[data-radix-popper-content-wrapper]')) return;
      setFilterPopoverOpen(false);
      filterButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [filterPopoverOpen]);

  const handleSort = (field: 'name' | 'sku' | 'defaultPrice') => {
    if (field === sortField) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };
  const openAdd = () => {
    router.push('/products/new');
  };
  const openEdit = (product: Product) => {
    router.push(`/products/${product.id}/edit`);
  };
  const printLabel = (product: Product) => {
    const code = product.baseBarcode || product.barcode || product.sku;
    const win = window.open('', '_blank', 'width=360,height=260');
    if (!win) {
      toast.error('Popup diblokir browser. Izinkan popup untuk mencetak label.');
      return;
    }
    const safe = (value: string) => value.replace(/[<>&]/g, '');
    let barcodeSvg = '';
    try {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      JsBarcode(svg, code, {
        format: 'CODE128',
        width: 1.5,
        height: 38,
        displayValue: true,
        fontSize: 10,
        margin: 0,
        background: '#ffffff',
        lineColor: '#000000',
        valid: (valid: boolean) => {
          if (!valid) throw new Error('invalid barcode');
        },
      });
      barcodeSvg = new XMLSerializer().serializeToString(svg);
    } catch {
      toast.error('Kode produk tidak dapat dibuat barcode Code128.');
      barcodeSvg = '';
    }
    win.document.write(`<!doctype html><html><head><title>Label ${safe(product.sku)}</title><style>@page{size:50mm 30mm;margin:2mm}body{font-family:system-ui,sans-serif;margin:0;padding:4px;text-align:center} .name{font-size:11px;font-weight:700;line-height:1.2} .sku{font-size:9px;margin-top:2px} .price{font-size:12px;font-weight:700;margin-top:3px} svg{max-width:100%;height:auto;margin-top:3px}</style></head><body><div class="name">${safe(product.name)}</div><div class="sku">${safe(product.sku)}</div><div class="price">${formatIDR(Number(product.defaultPrice ?? 0))}</div>${barcodeSvg || `<div class="sku">${safe(code)}</div>`}</body></html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  const handleDeactivate = async () => {
    if (!deactivateTarget) return;
    const product = deactivateTarget;
    setDeactivating(true);
    try {
      const res = await apiFetch(`/api/products/${product.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Gagal menonaktifkan produk');
      }
      setDeactivateTarget(null);
      toast.success(`Produk "${product.name}" dinonaktifkan`);
      void fetchProducts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Terjadi kesalahan');
    } finally {
      setDeactivating(false);
    }
  };
  const handleReactivate = async (product: Product) => {
    try {
      const res = await apiFetch(`/api/products/${product.id}/reactivate`, { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Gagal mengaktifkan produk');
      }
      toast.success(`Produk "${product.name}" diaktifkan kembali`);
      void fetchProducts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Terjadi kesalahan');
    }
  };
  async function handleCsvImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvImporting(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiFetch('/api/products/import', {
        method: 'POST',
        body: formData,
      });
      const json = (await res.json()) as {
        created?: number;
        updated?: number;
        skipped?: number;
        errors?: Array<{ row: number; itemCode: string; reason: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? 'Import gagal');
      toast.success(
        `Import selesai: ${json.created ?? 0} produk baru, ${json.updated ?? 0} diperbarui, ${json.skipped ?? 0} dilewati`,
      );
      setImportErrors(json.errors ?? []);
      void fetchProducts(1);
      setPage(1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import gagal');
    } finally {
      setCsvImporting(false);
      e.target.value = '';
    }
  }
  const isActive = (p: Product) => p.deletedAt === null;
  const startRow = pagination.total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(page * pageSize, pagination.total);
  const activeFilterCount =
    Number(statusFilter !== 'active') +
    [itemType, unitId, categoryId, brandId].filter(Boolean).length;
  const hasSearchOrFacetFilter = Boolean(
    debouncedSearch || itemType || unitId || categoryId || brandId,
  );

  const updateDraftFilters = useCallback(
    (patch: Partial<ProductFilterValues>) =>
      setDraftFilters((prev) => ({ ...prev, ...patch })),
    [],
  );

  const openFilterPanel = () => {
    setDraftFilters({
      status: statusFilter,
      itemType,
      unitId,
      unitLabel,
      categoryId,
      categoryLabel,
      brandId,
      brandLabel,
      sortField,
      sortDir,
    });
    if (window.matchMedia('(min-width: 768px)').matches) {
      setFilterSheetOpen(false);
      setFilterPopoverOpen(true);
    } else {
      setFilterPopoverOpen(false);
      setFilterSheetOpen(true);
    }
  };

  const closeFilterPanel = (restoreFocus = true) => {
    setFilterPopoverOpen(false);
    setFilterSheetOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => filterButtonRef.current?.focus());
    }
  };

  const applyDraftFilters = () => {
    setStatusFilter(draftFilters.status);
    setItemType(draftFilters.itemType);
    setUnitId(draftFilters.unitId);
    setUnitLabel(draftFilters.unitLabel);
    setCategoryId(draftFilters.categoryId);
    setCategoryLabel(draftFilters.categoryLabel);
    setBrandId(draftFilters.brandId);
    setBrandLabel(draftFilters.brandLabel);
    setSortField(draftFilters.sortField);
    setSortDir(draftFilters.sortDir);
    setPage(1);
    closeFilterPanel();
  };

  const resetPanelFilters = () => {
    setDraftFilters(DEFAULT_PRODUCT_FILTERS);
    setStatusFilter('active');
    setItemType('');
    setUnitId('');
    setUnitLabel('');
    setCategoryId('');
    setCategoryLabel('');
    setBrandId('');
    setBrandLabel('');
    setSortField('name');
    setSortDir('asc');
    setPage(1);
    closeFilterPanel();
  };

  const facetChips: Array<{
    key: string;
    label: string;
    clearLabel: string;
    onClear: () => void;
  }> = [];
  if (itemType) {
    facetChips.push({
      key: 'itemType',
      label: `Tipe: ${ITEM_TYPE_LABELS[itemType as ItemType] ?? itemType}`,
      clearLabel: 'Hapus filter tipe',
      onClear: () => setItemType(''),
    });
  }
  if (unitId) {
    facetChips.push({
      key: 'unitId',
      label: `Satuan: ${unitLabel || unitId}`,
      clearLabel: 'Hapus filter satuan',
      onClear: () => {
        setUnitId('');
        setUnitLabel('');
      },
    });
  }
  if (categoryId) {
    facetChips.push({
      key: 'categoryId',
      label: `Jenis: ${categoryLabel || categoryId}`,
      clearLabel: 'Hapus filter jenis',
      onClear: () => {
        setCategoryId('');
        setCategoryLabel('');
      },
    });
  }
  if (brandId) {
    facetChips.push({
      key: 'brandId',
      label: `Merek: ${brandLabel || brandId}`,
      clearLabel: 'Hapus filter merek',
      onClear: () => {
        setBrandId('');
        setBrandLabel('');
      },
    });
  }

  if (!auth || (auth.role !== 'admin' && auth.role !== 'owner')) return null;
  return (
    <div className="grid gap-6">
      <div className="min-w-0 rounded-[14px] border border-[#e2e6ec] bg-white p-5" aria-busy={loading}>
        {/* Header */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-baseline gap-2">
              <h2 className="text-[15px] font-semibold text-[#182230]">Manajemen Produk</h2>
              {!loading && (
                <span className="tabular-nums text-[12px] text-[#5a6675]">
                  {pagination.total} produk
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[12px] text-[#5a6675]">Kelola produk untuk tenant ini.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/templates/template-import-produk.xlsx"
              download="template-import-produk.xlsx"
              title="Unduh contoh format import (.xlsx) berisi contoh baris dan sheet Petunjuk"
              className="flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[#e2e6ec] bg-white px-3 py-2 text-[14px] font-medium text-[#5a6675] transition-colors hover:border-[#0f6d5f] hover:text-[#0f6d5f]"
            >
              <Download className="h-4 w-4" />
              Unduh Template
            </a>
            <button
              onClick={() => csvInputRef.current?.click()}
              disabled={csvImporting}
              className={cn(
                'flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[#e2e6ec] px-3 py-2 text-[14px] font-medium text-[#5a6675] transition-colors',
                'hover:border-[#0f6d5f] hover:text-[#0f6d5f]',
                'disabled:opacity-50 disabled:cursor-not-allowed',
                'bg-white',
              )}
            >
              {csvImporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              Import Excel
            </button>
            <button
              onClick={openAdd}
              className={cn(
                'flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-3 py-2 text-[14px] font-medium text-white transition-opacity hover:opacity-90 active:opacity-80',
                'bg-[#0f6d5f]',
              )}
            >
              <PlusCircle className="h-4 w-4" />
              Tambah Produk
            </button>
          </div>
        </div>
        {importErrors.length > 0 && (
          <details className="mb-4 rounded-[10px] border border-[#e2e6ec] bg-[#fffbf0] px-3 py-2">
            <summary className="cursor-pointer text-[12px] font-medium text-[#8a5300]">
              {importErrors.length} baris dilewati — lihat detail
            </summary>
            <ul className="mt-2 grid gap-1 text-[12px] text-[#5a6675]">
              {importErrors.map((err, i) => (
                <li key={i} className="tabular-nums">
                  Baris {err.row} · {err.itemCode} · {err.reason}
                </li>
              ))}
            </ul>
            <p className="m-0 mt-2 text-[12px] text-[#5a6675]">
              Arti kode alasan dan contoh format ada di sheet Petunjuk pada Template Excel.
            </p>
          </details>
        )}
        <input
          type="file"
          accept=".xlsx"
          ref={csvInputRef}
          onChange={(e) => void handleCsvImport(e)}
          className="hidden"
        />
        {/* Search + filter trigger */}
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="grid min-w-0 flex-1 gap-1">
            <label htmlFor="produk-search" className="text-[12px] font-medium text-[#5a6675]">
              Cari produk
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8a94a3]">
                <Search className="h-4 w-4" />
              </span>
              <input
                id="produk-search"
                type="search"
                placeholder="Nama, kode item, atau barcode…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={cn(
                  'h-11 w-full rounded-[10px] border border-[#e2e6ec] bg-white pl-9 pr-11 text-[14px] text-[#182230] placeholder:text-[#5a6675] sm:h-10',
                  'focus:border-[#0f6d5f] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20',
                  'transition-colors [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden',
                )}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[8px] text-[#8a94a3] transition-colors hover:text-[#5a6675] sm:h-10 sm:w-10"
                  aria-label="Hapus pencarian"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          <div className="relative">
            <button
              ref={filterButtonRef}
              type="button"
              onClick={openFilterPanel}
              aria-haspopup="dialog"
              aria-expanded={filterPopoverOpen || filterSheetOpen}
              aria-controls="produk-filter-panel"
              className={cn(
                'flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] border border-[#e2e6ec] bg-white px-4 text-[14px] font-medium text-[#182230] transition-colors hover:border-[#0f6d5f] sm:h-10 sm:min-h-[40px] sm:w-auto',
                activeFilterCount > 0 && 'border-[#0f6d5f]',
              )}
            >
              <SlidersHorizontal className="h-4 w-4" />
              Filter
              {activeFilterCount > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#0f6d5f] px-1.5 text-[12px] font-semibold tabular-nums text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {filterPopoverOpen && (
              <div
                id="produk-filter-panel"
                ref={filterPopoverRef}
                role="dialog"
                aria-label="Filter produk"
                tabIndex={-1}
                className="absolute right-0 top-full z-40 mt-2 max-h-[calc(100dvh-8rem)] w-[420px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-[14px] border border-[#e2e6ec] bg-white shadow-lg focus:outline-none"
              >
                <div className="flex items-center justify-between border-b border-[#e2e6ec] px-4 py-3">
                  <div>
                    <h3 className="m-0 text-[15px] font-semibold text-[#182230]">
                      Filter produk
                    </h3>
                    <p className="m-0 mt-0.5 text-[12px] text-[#5a6675]">
                      Atur status, urutan, dan kategori tampilan.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => closeFilterPanel()}
                    aria-label="Tutup filter"
                    className="flex h-11 w-11 flex-none items-center justify-center rounded-[10px] text-[#5a6675] transition-colors hover:bg-[#f7f8fa] hover:text-[#182230]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="px-4 py-4">
                  <ProductFilterFields
                    idPrefix="produk-popover-filter"
                    value={draftFilters}
                    onChange={updateDraftFilters}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-[#e2e6ec] bg-[#f7f8fa] px-4 py-3">
                  <button
                    type="button"
                    onClick={resetPanelFilters}
                    className="min-h-[44px] rounded-[10px] border border-[#e2e6ec] bg-white px-4 text-[14px] font-medium text-[#5a6675] transition-colors hover:border-[#182230] hover:text-[#182230]"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={applyDraftFilters}
                    className="min-h-[44px] rounded-[10px] bg-[#0f6d5f] px-5 text-[14px] font-medium text-white transition-opacity hover:opacity-90"
                  >
                    Terapkan
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Active filter chips */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'inline-flex h-10 items-center rounded-full border border-[#cbd2dc] bg-[#f7f8fa] px-3 text-[12px] font-medium text-[#5a6675]',
              statusFilter !== 'active' && 'gap-1 pr-1',
            )}
          >
            Status: {PRODUCT_STATUS_LABELS[statusFilter]}
            {statusFilter !== 'active' && (
              <button
                type="button"
                onClick={() => setStatusFilter('active')}
                aria-label="Kembalikan status ke Aktif"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#5a6675] transition-colors hover:bg-[#e8ecf2] hover:text-[#182230]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </span>
          {facetChips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex h-10 items-center gap-1 rounded-full border border-[#cbd2dc] bg-[#f7f8fa] pl-3 pr-1 text-[12px] font-medium text-[#5a6675]"
            >
              {chip.label}
              <button
                type="button"
                onClick={chip.onClear}
                aria-label={chip.clearLabel}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#5a6675] transition-colors hover:bg-[#e8ecf2] hover:text-[#182230]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetPanelFilters}
              className="min-h-[40px] rounded-[8px] px-2 text-[12px] font-medium text-[#5a6675] transition-colors hover:text-[#182230]"
            >
              Reset filter
            </button>
          )}
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {loading
            ? 'Memuat produk…'
            : pagination.total === 0
              ? 'Tidak ada produk'
              : `Menampilkan ${startRow}–${endRow} dari ${pagination.total} produk`}
        </p>
        {/* Table */}
        {loading ? (
          <div className="flex items-center justify-center py-12 text-[#5a6675]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Memuat…
          </div>
        ) : products.length === 0 ? (
          <div className="grid justify-items-center gap-3 py-12">
            <p className="m-0 text-center text-[14px] text-[#5a6675]">
              {hasSearchOrFacetFilter
                ? `Tidak ada produk yang cocok dengan filter${debouncedSearch ? ` "${debouncedSearch}"` : ''}.`
                : statusFilter === 'inactive'
                  ? 'Tidak ada produk nonaktif.'
                  : statusFilter === 'all'
                    ? 'Belum ada produk. Klik \u201cTambah Produk\u201d untuk mulai.'
                    : 'Tidak ada produk aktif untuk ditampilkan.'}
            </p>
            {(statusFilter === 'active' || activeFilterCount > 0) && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {statusFilter === 'active' && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('all')}
                    className="min-h-[44px] rounded-[10px] border border-[#0f6d5f] px-4 text-[14px] font-medium text-[#0f6d5f] transition-colors hover:bg-[#e2f2ee]"
                  >
                    {debouncedSearch
                      ? 'Cari juga di produk nonaktif'
                      : 'Tampilkan produk nonaktif juga'}
                  </button>
                )}
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={resetPanelFilters}
                    className="min-h-[44px] rounded-[10px] border border-[#e2e6ec] px-4 text-[14px] font-medium text-[#5a6675] transition-colors hover:border-[#182230] hover:text-[#182230]"
                  >
                    Reset filter
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Desktop table — the 8-column table needs ~985px to fit without clipping */}
            <div className="hidden min-[1340px]:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortableHead field="name" label="Nama" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    <SortableHead field="sku" label="Kode Item" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    <TableHead className="whitespace-nowrap text-[12px]">Tipe</TableHead>
                    <TableHead className="whitespace-nowrap text-[12px]">Satuan</TableHead>
                    <TableHead className="whitespace-nowrap text-[12px]">Jenis</TableHead>
                    <TableHead className="whitespace-nowrap text-[12px]">Merek</TableHead>
                    <SortableHead field="defaultPrice" label="Harga Jual" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    <TableHead className="whitespace-nowrap text-[12px]">
                      <span className="sr-only">Aksi</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {products.map((product) => {
                    const active = isActive(product);
                    return (
                      <TableRow key={product.id}>
                        <TableCell className="text-[14px] font-medium text-[#182230]">
                          <div className="flex flex-wrap items-center gap-2">
                            {product.name}
                            {typeof product.quickOrder === 'number' && (
                              <Badge variant="success" className="whitespace-nowrap !px-2 !py-0.5">
                                Cepat #{product.quickOrder}
                              </Badge>
                            )}
                            {!active && (
                              <span className="inline-flex items-center rounded-full bg-[#f0f2f5] px-2 py-0.5 text-[12px] font-medium text-[#5a6675]">
                                Nonaktif
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-[12px] text-[#5a6675]">
                          {product.sku}
                        </TableCell>
                        <TableCell className="text-[14px] text-[#5a6675]">
                          {ITEM_TYPE_LABELS[product.itemType as ItemType] ?? product.itemType}
                        </TableCell>
                        <TableCell className="text-[14px] text-[#5a6675] uppercase">
                          {product.unitRef?.code ?? '—'}
                        </TableCell>
                        <TableCell className="text-[14px] text-[#5a6675]">
                          {product.categoryRef ? (
                            <Badge variant="info" className="uppercase">
                              {product.categoryRef.name}
                            </Badge>
                          ) : (
                            <span className="text-[#c0c8d4]">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-[14px] text-[#5a6675]">
                          {product.brandRef ? (
                            <Badge variant="neutral" className="uppercase">
                              {product.brandRef.name}
                            </Badge>
                          ) : (
                            <span className="text-[#c0c8d4]">—</span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-[#182230]">
                          <div className="flex flex-col items-start gap-0.5">
                            <span className="font-mono text-[15px] font-bold tabular-nums">{formatIDR(product.defaultPrice)}</span>
                            {product.priceScheme && product.priceScheme !== 'SINGLE' && (
                              <Badge
                                variant="neutral"
                                className="whitespace-nowrap"
                                title={`Skema harga: ${PRICE_SCHEME_LABELS[product.priceScheme as PriceScheme] ?? product.priceScheme}`}
                              >
                                {PRICE_SCHEME_LABELS[product.priceScheme as PriceScheme] ??
                                  product.priceScheme}
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            {active ? (
                              <>
                                <button
                                  onClick={() => openEdit(product)}
                                  className="flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
                                  aria-label={`Edit ${product.name}`}
                                >
                                  <Pencil className="h-3 w-3" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => printLabel(product)}
                                  className="flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
                                  aria-label={`Cetak label ${product.name}`}
                                >
                                  <Printer className="h-3 w-3" />
                                  Label
                                </button>
                                <button
                                  onClick={() => setDeactivateTarget(product)}
                                  className="rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#a52b22] hover:border-[#a52b22] transition-colors"
                                  aria-label={`Nonaktifkan ${product.name}`}
                                >
                                  Nonaktifkan
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => void handleReactivate(product)}
                                className="rounded-md border border-[#0f6d5f] px-2 py-1 text-[12px] font-medium text-[#0f6d5f] hover:bg-[#e2f2ee] transition-colors"
                                aria-label={`Aktifkan ${product.name}`}
                              >
                                Aktifkan
                              </button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            {/* Mobile card list */}
            <ul className="min-[1340px]:hidden -mx-5 divide-y divide-[#e2e6ec] list-none m-0 p-0 border-t border-[#e2e6ec]">
              {products.map((product) => {
                const active = isActive(product);
                return (
                  <li
                    key={product.id}
                    className="px-5 py-4 grid gap-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="m-0 text-[14px] font-semibold text-[#182230] truncate">
                          {product.name}
                        </p>
                        <p className="m-0 mt-0.5 font-mono text-[12px] text-[#5a6675]">
                          {product.sku}
                          {product.unitRef?.code ? ' · ' + product.unitRef.code.toUpperCase() : ''}
                          {' · '}
                          {ITEM_TYPE_LABELS[product.itemType as ItemType] ?? product.itemType}
                        </p>
                        {(product.categoryRef || product.brandRef || typeof product.quickOrder === 'number') && (
                          <div className="m-0 mt-1 flex flex-wrap gap-1">
                            {typeof product.quickOrder === 'number' && (
                              <Badge variant="success" className="whitespace-nowrap !px-2 !py-0.5">
                                Cepat #{product.quickOrder}
                              </Badge>
                            )}
                            {product.categoryRef && (
                              <Badge variant="info" className="uppercase !px-2 !py-0.5">
                                {product.categoryRef.name}
                              </Badge>
                            )}
                            {product.brandRef && (
                              <Badge variant="neutral" className="uppercase !px-2 !py-0.5">
                                {product.brandRef.name}
                              </Badge>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="flex-none flex flex-col items-end gap-1">
                        <span className="font-mono text-[15px] font-bold tabular-nums text-[#182230]">
                          {formatIDR(product.defaultPrice)}
                        </span>
                        {product.priceScheme && product.priceScheme !== 'SINGLE' && (
                          <Badge
                            variant="neutral"
                            className="whitespace-nowrap !px-2 !py-0.5"
                            title={`Skema harga: ${PRICE_SCHEME_LABELS[product.priceScheme as PriceScheme] ?? product.priceScheme}`}
                          >
                            {PRICE_SCHEME_LABELS[product.priceScheme as PriceScheme] ??
                              product.priceScheme}
                          </Badge>
                        )}
                        {!active && (
                          <span className="inline-flex items-center rounded-full bg-[#f0f2f5] px-2 py-0.5 text-[12px] font-medium text-[#5a6675]">
                            Nonaktif
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      {active ? (
                        <>
                          <button
                            onClick={() => openEdit(product)}
                            className="flex min-h-[44px] items-center gap-1.5 rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
                            aria-label={`Edit ${product.name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => printLabel(product)}
                            className="flex min-h-[44px] items-center gap-1.5 rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
                            aria-label={`Cetak label ${product.name}`}
                          >
                            <Printer className="h-3.5 w-3.5" />
                            Label
                          </button>
                          <button
                            onClick={() => setDeactivateTarget(product)}
                            className="min-h-[44px] rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#a52b22] hover:border-[#a52b22] hover:bg-[#fff5f5] transition-colors"
                            aria-label={`Nonaktifkan ${product.name}`}
                          >
                            Nonaktifkan
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => void handleReactivate(product)}
                          className="min-h-[44px] rounded-[7px] border border-[#0f6d5f] px-3 py-1.5 text-[12px] font-medium text-[#0f6d5f] hover:bg-[#e2f2ee] transition-colors"
                          aria-label={`Aktifkan ${product.name}`}
                        >
                          Aktifkan
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {/* Pagination */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e6ec] pt-4">
              <p className="text-[12px] text-[#5a6675]">
                Menampilkan <span className="tabular-nums">{startRow}–{endRow}</span> dari{' '}
                <span className="tabular-nums">{pagination.total}</span> data
              </p>
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] text-[#5a6675]">Baris</span>
                  <Select
                    value={String(pageSize)}
                    onValueChange={(value) => {
                      setPageSize(Number(value) as 10 | 25 | 50);
                      setPage(1);
                    }}
                  >
                    <SelectTrigger
                      className="h-9 min-h-0 w-20 text-[14px]"
                      aria-label="Jumlah baris per halaman"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[10, 25, 50].map((n) => (
                        <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <span className="hidden h-4 w-px bg-[#e2e6ec] sm:block" aria-hidden="true" />
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    className="min-h-[44px] rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    ← Sebelumnya
                  </button>
                  <span className="text-[12px] text-[#5a6675] tabular-nums">
                    {page} / {pagination.totalPages}
                  </span>
                  <button
                    onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                    disabled={page >= pagination.totalPages}
                    className="min-h-[44px] rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Berikutnya →
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Mobile filter bottom sheet */}
      <DialogPrimitive.Root
        open={filterSheetOpen}
        onOpenChange={(open) => {
          if (open) setFilterSheetOpen(true);
          else closeFilterPanel();
        }}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[rgba(15,22,33,0.5)] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            id="produk-filter-panel"
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] w-full flex-col gap-0 rounded-t-[14px] border border-b-0 border-[#e2e6ec] bg-white p-0 shadow-lg focus:outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-bottom-full data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-full"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#e2e6ec] px-4 py-3">
              <div className="min-w-0">
                <DialogPrimitive.Title className="m-0 text-[15px] font-semibold text-[#182230]">
                  Filter produk
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="m-0 mt-0.5 text-[12px] text-[#5a6675]">
                  Atur status, urutan, dan kategori tampilan.
                </DialogPrimitive.Description>
              </div>
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  aria-label="Tutup filter"
                  className="flex h-11 w-11 flex-none items-center justify-center rounded-[10px] text-[#5a6675] transition-colors hover:bg-[#f7f8fa] hover:text-[#182230]"
                >
                  <X className="h-4 w-4" />
                </button>
              </DialogPrimitive.Close>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              <ProductFilterFields
                idPrefix="produk-sheet-filter"
                value={draftFilters}
                onChange={updateDraftFilters}
              />
            </div>
            <div className="border-t border-[#e2e6ec] bg-[#f7f8fa] px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={resetPanelFilters}
                  className="min-h-[44px] flex-1 rounded-[10px] border border-[#e2e6ec] bg-white px-4 text-[14px] font-medium text-[#5a6675] transition-colors hover:border-[#182230] hover:text-[#182230]"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={applyDraftFilters}
                  className="min-h-[44px] flex-1 rounded-[10px] bg-[#0f6d5f] px-4 text-[14px] font-medium text-white transition-opacity hover:opacity-90"
                >
                  Terapkan
                </button>
              </div>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <AlertDialog
        open={deactivateTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deactivating) setDeactivateTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[15px] font-semibold text-[#182230]">
              Nonaktifkan Produk &ldquo;{deactivateTarget?.name}&rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[14px] text-[#5a6675]">
              Produk akan disembunyikan dari daftar aktif. Riwayat transaksi tetap tersimpan dan
              produk bisa diaktifkan kembali lewat filter Nonaktif.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => setDeactivateTarget(null)}
              disabled={deactivating}
              className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]/30"
            >
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleDeactivate();
              }}
              disabled={deactivating}
              className={cn(
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]/30',
                deactivating && 'opacity-60 cursor-not-allowed',
              )}
            >
              {deactivating && <Loader2 className="mr-1.5 inline h-3.5 w-3.5 animate-spin" />}
              Nonaktifkan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
