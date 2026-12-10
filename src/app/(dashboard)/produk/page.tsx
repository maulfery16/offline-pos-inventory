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
} from 'lucide-react';
import { apiFetch } from '@/core/auth/client';
import { formatIDR } from '@/shared/utils';
import { useAuthPayload } from '@/core/auth/useAuthPayload';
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
interface Product {
  id: string;
  name: string;
  sku: string;
  itemType: string;
  barcode: string | null;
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
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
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
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(25);
  const [pagination, setPagination] = useState<{
    total: number;
    totalPages: number;
    limit: number;
  }>({ total: 0, totalPages: 1, limit: 25 });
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
      loadOptions<{ id: string; code: string; name: string | null }>('/api/units'),
      loadOptions<{ id: string; name: string }>('/api/categories'),
      loadOptions<{ id: string; name: string }>('/api/brands'),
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
      return <ChevronsUpDown className="ml-1 inline h-3 w-3 text-[#8a94a3]" />;
    return sortDir === 'asc' ? (
      <ChevronUp className="ml-1 inline h-3 w-3 text-[#0f6d5f]" />
    ) : (
      <ChevronDown className="ml-1 inline h-3 w-3 text-[#0f6d5f]" />
    );
  };
  const openAdd = () => {
    router.push('/produk/tambah');
  };
  const openEdit = (product: Product) => {
    router.push(`/produk/${product.id}/edit`);
  };

  const handleDeactivate = async (product: Product) => {
    try {
      const res = await apiFetch(`/api/products/${product.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Gagal menonaktifkan produk');
      }
      toast.success(`Produk "${product.name}" dinonaktifkan`);
      void fetchProducts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Terjadi kesalahan');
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
  if (!auth) return null;
  return (
    <div className="grid gap-6">
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-5">
        {/* Header */}
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#182230]">Manajemen Produk</h2>
            <p className="mt-0.5 text-[12px] text-[#5a6675]">Kelola produk untuk tenant ini.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={openAdd}
              className={cn(
                'flex items-center gap-1.5 rounded-[10px] px-3 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 active:opacity-80',
                'bg-[#0f6d5f]',
              )}
            >
              <PlusCircle className="h-4 w-4" />
              Tambah Produk
            </button>
          </div>
        </div>
        {/* Import Excel */}
        <div className="flex gap-2 items-center mb-4">
          <button
            onClick={() => csvInputRef.current?.click()}
            disabled={csvImporting}
            className={cn(
              'flex items-center gap-1.5 rounded-[10px] border border-[#e2e6ec] px-3 py-2 text-[13px] font-medium text-[#5a6675] transition-colors',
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
        {/* Search + status filter */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8a94a3] pointer-events-none">
              <Search className="h-4 w-4" />
            </span>
            <input
              type="search"
              placeholder="Cari nama, kode item, barcode…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={cn(
                'h-9 w-full rounded-[10px] border border-[#e2e6ec] bg-white pl-9 pr-9 text-[13px] text-[#182230] placeholder:text-[#8a94a3]',
                'focus:border-[#0f6d5f] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20',
                'transition-colors',
              )}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8a94a3] hover:text-[#5a6675] transition-colors"
                aria-label="Hapus pencarian"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <span className="text-[12px] text-[#5a6675]">Status</span>
          <Select
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as typeof statusFilter)}
          >
            <SelectTrigger
              className="h-9 min-h-0 w-32 text-[13px]"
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
          <span className="text-[12px] text-[#5a6675]">Tampilkan</span>
          <Select
            value={String(pageSize)}
            onValueChange={(value) => {
              setPageSize(Number(value) as 10 | 25 | 50);
              setPage(1);
            }}
          >
            <SelectTrigger
              className="h-9 min-h-0 w-20 text-[13px]"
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
          <span className="text-[12px] text-[#5a6675]">baris</span>
        </div>
        {/* Facet filters */}
        <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <SearchableSelect
            value={itemType || ALL}
            onValueChange={(value) => setItemType(value === ALL ? '' : value)}
            ariaLabel="Filter tipe item"
            searchPlaceholder="Cari tipe…"
            options={[
              { value: ALL, label: 'Semua tipe' },
              ...ITEM_TYPE_OPTIONS.map((opt) => ({ value: opt.value as string, label: opt.label })),
            ]}
            className="h-9 min-h-0 text-[13px]"
          />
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
            className="h-9 min-h-0 text-[13px]"
          />
          <SearchableSelect
            value={categoryId || ALL}
            onValueChange={(value) => setCategoryId(value === ALL ? '' : value)}
            ariaLabel="Filter jenis"
            searchPlaceholder="Cari jenis…"
            options={[
              { value: ALL, label: 'Semua jenis' },
              ...filterOptions.categories.map((c) => ({ value: c.id, label: c.name })),
            ]}
            className="h-9 min-h-0 text-[13px]"
          />
          <SearchableSelect
            value={brandId || ALL}
            onValueChange={(value) => setBrandId(value === ALL ? '' : value)}
            ariaLabel="Filter merek"
            searchPlaceholder="Cari merek…"
            options={[
              { value: ALL, label: 'Semua merek' },
              ...filterOptions.brands.map((b) => ({ value: b.id, label: b.name })),
            ]}
            className="h-9 min-h-0 text-[13px]"
          />
        </div>
        {/* Table */}
        {loading ? (
          <div className="flex items-center justify-center py-12 text-[#5a6675]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Memuat…
          </div>
        ) : products.length === 0 ? (
          <p className="py-12 text-center text-[13px] text-[#8a94a3]">
            {debouncedSearch || itemType || unitId || categoryId || brandId
              ? `Tidak ada produk yang cocok dengan filter${debouncedSearch ? ` "${debouncedSearch}"` : ''}.`
              : statusFilter === 'inactive'
                ? 'Tidak ada produk nonaktif.'
                : 'Belum ada produk. Klik \u201cTambah Produk\u201d untuk mulai.'}
          </p>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden sm:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead
                      className="cursor-pointer select-none text-[12px] hover:text-[#0f6d5f] transition-colors"
                      onClick={() => handleSort('name')}
                    >
                      Nama <SortIcon field="name" />
                    </TableHead>
                    <TableHead
                      className="cursor-pointer select-none text-[12px] hover:text-[#0f6d5f] transition-colors"
                      onClick={() => handleSort('sku')}
                    >
                      Kode Item <SortIcon field="sku" />
                    </TableHead>
                    <TableHead className="text-[12px]">Tipe</TableHead>
                    <TableHead className="text-[12px]">Satuan</TableHead>
                    <TableHead className="text-[12px]">Jenis</TableHead>
                    <TableHead className="text-[12px]">Merek</TableHead>
                    <TableHead
                      className="cursor-pointer select-none text-[12px] hover:text-[#0f6d5f] transition-colors"
                      onClick={() => handleSort('defaultPrice')}
                    >
                      Harga Jual <SortIcon field="defaultPrice" />
                    </TableHead>
                    <TableHead className="text-[12px]">Status</TableHead>
                    <TableHead className="text-[12px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {products.map((product) => {
                    const active = isActive(product);
                    return (
                      <TableRow key={product.id} className={cn(!active && 'opacity-50')}>
                        <TableCell className="text-[13px] font-medium text-[#182230]">
                          {product.name}
                        </TableCell>
                        <TableCell className="font-mono text-[12px] text-[#5a6675]">
                          {product.sku}
                        </TableCell>
                        <TableCell className="text-[13px] text-[#5a6675]">
                          {ITEM_TYPE_LABELS[product.itemType as ItemType] ?? product.itemType}
                        </TableCell>
                        <TableCell className="text-[13px] text-[#5a6675] uppercase">
                          {product.unitRef?.code ?? '—'}
                        </TableCell>
                        <TableCell className="text-[13px] text-[#5a6675]">
                          {product.categoryRef ? (
                            <span className="inline-flex items-center rounded-full bg-[#eef4fb] px-2 py-0.5 text-[11px] font-medium text-[#12507f] uppercase">
                              {product.categoryRef.name}
                            </span>
                          ) : (
                            <span className="text-[#c0c8d4]">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-[13px] text-[#5a6675]">
                          {product.brandRef ? (
                            <span className="inline-flex items-center rounded-full bg-[#f4f0fb] px-2 py-0.5 text-[11px] font-medium text-[#6b3fa0] uppercase">
                              {product.brandRef.name}
                            </span>
                          ) : (
                            <span className="text-[#c0c8d4]">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-[13px] text-[#182230]">
                          <div className="flex flex-col items-start gap-0.5">
                            <span className="tabular-nums">{formatIDR(product.defaultPrice)}</span>
                            {product.priceScheme && product.priceScheme !== 'SINGLE' && (
                              <span className="rounded-full bg-[#fdf0da] px-1.5 py-0.5 text-[10px] font-medium text-[#8a5300]">
                                {PRICE_SCHEME_LABELS[product.priceScheme as PriceScheme] ??
                                  product.priceScheme}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
                              active
                                ? 'bg-[#e6f4f0] text-[#0f6d5f]'
                                : 'bg-[#f0f2f5] text-[#8a94a3]',
                            )}
                          >
                            {active ? 'Aktif' : 'Nonaktif'}
                          </span>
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
                                  onClick={() => void handleDeactivate(product)}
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
            <ul className="sm:hidden -mx-5 divide-y divide-[#e2e6ec] list-none m-0 p-0 border-t border-[#e2e6ec]">
              {products.map((product) => {
                const active = isActive(product);
                return (
                  <li
                    key={product.id}
                    className={cn('px-5 py-4 grid gap-2', !active && 'opacity-50')}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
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
                          <p className="m-0 mt-1 flex flex-wrap gap-1">
                            {product.categoryRef && (
                              <span className="inline-flex items-center rounded-full bg-[#eef4fb] px-2 py-0.5 text-[11px] font-medium text-[#12507f] uppercase">
                                {product.categoryRef.name}
                              </span>
                            )}
                            {product.brandRef && (
                              <span className="inline-flex items-center rounded-full bg-[#f4f0fb] px-2 py-0.5 text-[11px] font-medium text-[#6b3fa0] uppercase">
                                {product.brandRef.name}
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                      <div className="flex-none flex flex-col items-end gap-1">
                        <span className="text-[14px] font-semibold tabular-nums text-[#182230]">
                          {formatIDR(product.defaultPrice)}
                        </span>
                        {product.priceScheme && product.priceScheme !== 'SINGLE' && (
                          <span className="rounded-full bg-[#fdf0da] px-1.5 py-0.5 text-[10px] font-medium text-[#8a5300]">
                            {PRICE_SCHEME_LABELS[product.priceScheme as PriceScheme] ??
                              product.priceScheme}
                          </span>
                        )}
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
                            active ? 'bg-[#e6f4f0] text-[#0f6d5f]' : 'bg-[#f0f2f5] text-[#8a94a3]',
                          )}
                        >
                          {active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      {active ? (
                        <>
                          <button
                            onClick={() => openEdit(product)}
                            className="flex items-center gap-1.5 rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
                            aria-label={`Edit ${product.name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            onClick={() => void handleDeactivate(product)}
                            className="rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#a52b22] hover:border-[#a52b22] hover:bg-[#fff5f5] transition-colors"
                            aria-label={`Nonaktifkan ${product.name}`}
                          >
                            Nonaktifkan
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => void handleReactivate(product)}
                          className="rounded-[7px] border border-[#0f6d5f] px-3 py-1.5 text-[12px] font-medium text-[#0f6d5f] hover:bg-[#e2f2ee] transition-colors"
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
              <p className="text-[12px] text-[#8a94a3]">
                Menampilkan <span className="tabular-nums">{startRow}–{endRow}</span> dari{' '}
                <span className="tabular-nums">{pagination.total}</span> data
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  ← Sebelumnya
                </button>
                <span className="text-[12px] text-[#5a6675] tabular-nums">
                  {page} / {pagination.totalPages}
                </span>
                <button
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  disabled={page >= pagination.totalPages}
                  className="rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Berikutnya →
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
