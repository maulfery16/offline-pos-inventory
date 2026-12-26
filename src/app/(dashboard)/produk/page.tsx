'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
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
  Printer,
} from 'lucide-react';
import JsBarcode from 'jsbarcode';
import { apiFetch } from '@/core/auth/client';
import { formatIDR } from '@/shared/utils';
import { useAuthPayload } from '@/core/auth/useAuthPayload';
import { useRequireAuth } from '@/core/auth/useRequireAuth';
import { cn } from '@/shared/utils/index';
import { ITEM_TYPE_LABELS, ITEM_TYPE_OPTIONS, type ItemType } from '@/shared/constants/itemType';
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
  SearchableSelect,
} from '@/shared/components/ui/select';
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
  deletedAt: string | null;
}
const ALL = '__all__';

/** Filter dropdown options; empty list on failure so the page still renders. */
async function loadOptions<T>(url: string): Promise<T[]> {
  try {
    const res = await apiFetch(url);
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: T[] };
    return json.data ?? [];
  } catch {
    return [];
  }
}
export default function ProdukPage() {
  const auth = useAuthPayload();
  useRequireAuth(['admin']);
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [deactivateTarget, setDeactivateTarget] = useState<Product | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [itemType, setItemType] = useState('');
  const [unitId, setUnitId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [filterOptions, setFilterOptions] = useState<{
    units: { id: string; code: string; name: string | null }[];
    categories: { id: string; name: string }[];
    brands: { id: string; name: string }[];
  }>({ units: [], categories: [], brands: [] });
  const [sortField, setSortField] = useState<'name' | 'sku' | 'defaultPrice'>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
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
    Array<{ row: number; kodeItem: string; reason: string }>
  >([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    setPage(1);
  }, [sortField, sortDir, statusFilter, itemType, unitId, categoryId, brandId]);
  // Filter dropdown choices — loaded once; failures leave the filters empty.
  useEffect(() => {
    void Promise.all([
      loadOptions<{ id: string; code: string; name: string | null }>('/api/units?limit=200'),
      loadOptions<{ id: string; name: string }>('/api/categories?limit=200'),
      loadOptions<{ id: string; name: string }>('/api/brands?limit=200'),
    ]).then(([units, categories, brands]) => setFilterOptions({ units, categories, brands }));
  }, []);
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
    void fetchProducts();
  }, [fetchProducts]);
  const handleSort = (field: 'name' | 'sku' | 'defaultPrice') => {
    if (field === sortField) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };
  const SortIcon = ({ field }: { field: 'name' | 'sku' | 'defaultPrice' }) => {
    if (sortField !== field)
      return <ChevronsUpDown className="ml-1 inline h-3 w-3 flex-none text-[#8a94a3]" />;
    return sortDir === 'asc' ? (
      <ChevronUp className="ml-1 inline h-3 w-3 flex-none text-[#182230]" />
    ) : (
      <ChevronDown className="ml-1 inline h-3 w-3 flex-none text-[#182230]" />
    );
  };
  const SortableHead = ({
    field,
    label,
  }: {
    field: 'name' | 'sku' | 'defaultPrice';
    label: string;
  }) => (
    <TableHead
      aria-sort={
        sortField === field ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'
      }
      className="whitespace-nowrap text-[12px] text-[#5a6675]"
    >
      <button
        type="button"
        onClick={() => handleSort(field)}
        className="inline-flex items-center rounded-[6px] font-medium text-inherit transition-colors hover:text-[#0f6d5f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]/30"
      >
        {label} <SortIcon field={field} />
      </button>
    </TableHead>
  );
  const openAdd = () => {
    router.push('/produk/tambah');
  };
  const openEdit = (product: Product) => {
    router.push(`/produk/${product.id}/edit`);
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
        errors?: Array<{ row: number; kodeItem: string; reason: string }>;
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
  const hasFilters =
    Boolean(debouncedSearch || itemType || unitId || categoryId || brandId) ||
    statusFilter !== 'active';
  const resetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setStatusFilter('active');
    setItemType('');
    setUnitId('');
    setCategoryId('');
    setBrandId('');
  };
  if (!auth || auth.role !== 'admin') return null;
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
                  Baris {err.row} · {err.kodeItem} · {err.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
        <input
          type="file"
          accept=".xlsx"
          ref={csvInputRef}
          onChange={(e) => void handleCsvImport(e)}
          className="hidden"
        />
        {/* Search, status, sort */}
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-[minmax(0,1fr)_10rem_11rem]">
          <div className="col-span-2 grid gap-1 lg:col-span-1">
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
                  'h-10 w-full rounded-[10px] border border-[#e2e6ec] bg-white pl-9 pr-10 text-[14px] text-[#182230] placeholder:text-[#5a6675]',
                  'focus:border-[#0f6d5f] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20',
                  'transition-colors',
                )}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-[6px] text-[#8a94a3] transition-colors hover:text-[#5a6675]"
                  aria-label="Hapus pencarian"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          <div className="grid gap-1">
            <span className="text-[12px] font-medium text-[#5a6675]">Status</span>
            <Select
              value={statusFilter}
              onValueChange={(value) => setStatusFilter(value as typeof statusFilter)}
            >
              <SelectTrigger
                className="h-10 min-h-0 w-full text-[14px]"
                aria-label="Filter status produk"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Aktif</SelectItem>
                <SelectItem value="inactive">Nonaktif</SelectItem>
                <SelectItem value="all">Semua</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1">
            <span className="text-[12px] font-medium text-[#5a6675]">Urutkan</span>
            <Select
              value={`${sortField}:${sortDir}`}
              onValueChange={(value) => {
                const [field, dir] = value.split(':') as [typeof sortField, typeof sortDir];
                setSortField(field);
                setSortDir(dir);
                setPage(1);
              }}
            >
              <SelectTrigger
                className="h-10 min-h-0 w-full text-[14px]"
                aria-label="Urutkan produk"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="name:asc">Nama A–Z</SelectItem>
                <SelectItem value="name:desc">Nama Z–A</SelectItem>
                <SelectItem value="sku:asc">Kode A–Z</SelectItem>
                <SelectItem value="sku:desc">Kode Z–A</SelectItem>
                <SelectItem value="defaultPrice:asc">Harga terendah</SelectItem>
                <SelectItem value="defaultPrice:desc">Harga tertinggi</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {/* Facet filters */}
        <div className="mb-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span
              id="produk-filter-label"
              className="text-[12px] font-semibold uppercase tracking-wide text-[#5a6675]"
            >
              Filter
            </span>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium text-[#5a6675] transition-colors hover:text-[#182230]"
              >
                Hapus filter
              </button>
            )}
          </div>
          <div
            role="group"
            aria-labelledby="produk-filter-label"
            className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4"
          >
            <div className="grid gap-1">
              <span className="text-[12px] font-medium text-[#5a6675]">Tipe</span>
              <SearchableSelect
                value={itemType || ALL}
                onValueChange={(value) => setItemType(value === ALL ? '' : value)}
                ariaLabel="Filter tipe item"
                searchPlaceholder="Cari tipe…"
                options={[
                  { value: ALL, label: 'Semua tipe' },
                  ...ITEM_TYPE_OPTIONS.map((opt) => ({ value: opt.value as string, label: opt.label })),
                ]}
                className="h-10 min-h-0 w-full text-[14px]"
              />
            </div>
            <div className="grid gap-1">
              <span className="text-[12px] font-medium text-[#5a6675]">Satuan</span>
              <SearchableSelect
                value={unitId || ALL}
                onValueChange={(value) => setUnitId(value === ALL ? '' : value)}
                ariaLabel="Filter satuan"
                searchPlaceholder="Cari satuan…"
                options={[
                  { value: ALL, label: 'Semua satuan' },
                  ...filterOptions.units.map((u) => ({
                    value: u.id,
                    label: u.name ? `${u.code} · ${u.name}` : u.code,
                  })),
                ]}
                className="h-10 min-h-0 w-full text-[14px]"
              />
            </div>
            <div className="grid gap-1">
              <span className="text-[12px] font-medium text-[#5a6675]">Jenis</span>
              <SearchableSelect
                value={categoryId || ALL}
                onValueChange={(value) => setCategoryId(value === ALL ? '' : value)}
                ariaLabel="Filter jenis"
                searchPlaceholder="Cari jenis…"
                options={[
                  { value: ALL, label: 'Semua jenis' },
                  ...filterOptions.categories.map((c) => ({ value: c.id, label: c.name })),
                ]}
                className="h-10 min-h-0 w-full text-[14px]"
              />
            </div>
            <div className="grid gap-1">
              <span className="text-[12px] font-medium text-[#5a6675]">Merek</span>
              <SearchableSelect
                value={brandId || ALL}
                onValueChange={(value) => setBrandId(value === ALL ? '' : value)}
                ariaLabel="Filter merek"
                searchPlaceholder="Cari merek…"
                options={[
                  { value: ALL, label: 'Semua merek' },
                  ...filterOptions.brands.map((b) => ({ value: b.id, label: b.name })),
                ]}
                className="h-10 min-h-0 w-full text-[14px]"
              />
            </div>
          </div>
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
              {debouncedSearch || itemType || unitId || categoryId || brandId
                ? `Tidak ada produk yang cocok dengan filter${debouncedSearch ? ` "${debouncedSearch}"` : ''}.`
                : statusFilter === 'inactive'
                  ? 'Tidak ada produk nonaktif.'
                  : 'Belum ada produk. Klik \u201cTambah Produk\u201d untuk mulai.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop table — the 8-column table needs ~985px to fit without clipping */}
            <div className="hidden min-[1340px]:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortableHead field="name" label="Nama" />
                    <SortableHead field="sku" label="Kode Item" />
                    <TableHead className="whitespace-nowrap text-[12px]">Tipe</TableHead>
                    <TableHead className="whitespace-nowrap text-[12px]">Satuan</TableHead>
                    <TableHead className="whitespace-nowrap text-[12px]">Jenis</TableHead>
                    <TableHead className="whitespace-nowrap text-[12px]">Merek</TableHead>
                    <SortableHead field="defaultPrice" label="Harga Jual" />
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
                        {(product.categoryRef || product.brandRef) && (
                          <div className="m-0 mt-1 flex flex-wrap gap-1">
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
