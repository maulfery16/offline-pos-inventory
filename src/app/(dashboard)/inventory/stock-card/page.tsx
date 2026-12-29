'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, BookOpen, Download, Loader2 } from 'lucide-react';

import {
  fetchInventoryProductsByIds,
  lookupInventoryProduct,
  toInventoryProductFromOption,
  type InventoryProductOption,
} from '@/features/inventory/productClient';
import type { InventoryProduct } from '@/features/inventory/types';
import { useKeyboardScanner } from '@/features/pos/hardware/useKeyboardScanner';
import { toast } from 'sonner';
import { apiFetch, decodeSessionRole } from '@/core/auth/client';
import { cn, formatDateTime } from '@/shared/utils';
import { escapeCsvCell } from '@/shared/utils/csv';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';
import { MOVEMENT_TYPE_LABELS } from '@/features/inventory/movements';
import {
  fetchAllStockCardMovements,
  type StockCardMovement,
} from '@/features/inventory/stockCardRows';

interface CardData {
  product: { id: string; name: string; sku: string };
  openingBalance: number;
  hasMore: boolean;
  from: string | null;
  to: string | null;
  movements: StockCardMovement[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export default function StockCardPage() {
  const router = useRouter();
  const [knownProducts, setKnownProducts] = useState<Record<string, InventoryProduct>>({});
  const rememberProduct = useCallback((product: InventoryProduct) => {
    setKnownProducts((prev) => ({ ...prev, [product.id]: product }));
  }, []);

  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    const role = decodeSessionRole();
    if (role === 'admin' || role === 'owner') setIsAdmin(true);
    else router.replace('/inventory');
  }, [router]);

  const [productId, setProductId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<CardData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);

  useEffect(() => {
    setPage(1);
  }, [productId, from, to]);

  useKeyboardScanner((rawCode) => {
    void lookupInventoryProduct(rawCode)
      .then((product) => {
        if (!product) {
          toast.error('Barcode tidak ditemukan.');
          return;
        }
        rememberProduct(product);
        setProductId(product.id);
        toast.success(`${product.name} ditampilkan.`);
      })
      .catch(() => toast.error('Barcode tidak ditemukan.'));
  }, { captureInputs: true, minLength: 4 });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('product');
    if (requested) setProductId(requested);
  }, []);

  useEffect(() => {
    if (!productId || knownProducts[productId]) return;
    let cancelled = false;
    fetchInventoryProductsByIds([productId])
      .then(([product]) => {
        if (!cancelled && product) rememberProduct(product);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [productId, knownProducts, rememberProduct]);

  useEffect(() => {
    if (!productId) {
      setData(null);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setError('');
    const params = new URLSearchParams({
      productId,
      page: String(page),
      limit: String(pageSize),
    });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    apiFetch(`/api/inventory/movements?${params.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error('failed');
        return res.json() as Promise<CardData>;
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch(() => {
        if (!cancelled) {
          setData(null);
          setError('Kartu stok tidak bisa dimuat. Coba lagi.');
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [productId, from, to, page, pageSize]);

  const totals = useMemo(() => {
    if (!data) return { in: 0, out: 0 };
    return data.movements.reduce(
      (sum, movement) => {
        if (movement.qtyDelta > 0) sum.in += movement.qtyDelta;
        if (movement.qtyDelta < 0) sum.out += Math.abs(movement.qtyDelta);
        return sum;
      },
      { in: 0, out: 0 },
    );
  }, [data]);

  const exportMovements = async () => {
    if (!data || isExporting) return;
    setIsExporting(true);
    try {
      const allMovements = await fetchAllStockCardMovements({
        productId: data.product.id,
        from: data.from ?? '',
        to: data.to ?? '',
      });
      const header = ['Waktu', 'Tipe', 'Referensi', 'Batch', 'Masuk', 'Keluar', 'Saldo', 'HPP', 'Catatan'];
      const lines = allMovements.map((movement) =>
        [
          formatDateTime(movement.createdAt),
          MOVEMENT_TYPE_LABELS[movement.type] ?? movement.type,
          movement.referenceNumber ?? '',
          movement.batchNumber ?? '',
          movement.qtyDelta > 0 ? movement.qtyDelta : '',
          movement.qtyDelta < 0 ? Math.abs(movement.qtyDelta) : '',
          movement.balance,
          movement.unitCost,
          movement.note ?? movement.userName ?? '',
        ].map(escapeCsvCell).join(','),
      );
      const csv = `\uFEFF${[header.join(','), ...lines].join('\n')}`;
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `kartu-stok-${data.product.sku}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengekspor kartu stok');
    } finally {
      setIsExporting(false);
    }
  };

  if (!isAdmin) return null;

  const selected = productId ? knownProducts[productId] : undefined;
  const category = selected?.categoryName ?? null;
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
          <h2 className="m-0 mt-2 text-[15px] font-semibold text-[#182230]">Kartu stok</h2>
          <p className="m-0 mt-1 text-[13px] text-[#5a6675]">
            Riwayat masuk, keluar, opname, dan koreksi per produk beserta saldo berjalan.
          </p>
        </div>
      </section>

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white p-4 lg:p-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid flex-1 min-w-[240px] max-w-[460px] gap-1.5 text-xs font-medium text-[#5a6675]">
            Pilih produk
            <AsyncSearchableSelect<InventoryProductOption>
              endpoint="/api/products"
              extraQuery="stockOnly=1"
              value={productId}
              onValueChange={setProductId}
              onSelectRow={(option) => rememberProduct(toInventoryProductFromOption(option))}
              selectedOption={
                selected
                  ? { value: selected.id, label: `${selected.name} · ${selected.sku}` }
                  : null
              }
              mapOption={(product) => ({
                value: product.id,
                label: `${product.name} · ${product.sku}`,
              })}
              placeholder="Cari nama atau SKU…"
              searchPlaceholder="Ketik nama atau SKU…"
              emptyMessage="Produk tidak ditemukan."
              ariaLabel="Pilih produk untuk kartu stok"
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Dari tanggal
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-[#5a6675]">
            Sampai tanggal
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] px-3 text-[14px] text-[#182230] focus:border-[#0f6d5f] focus:outline-none"
            />
          </label>
          {(from || to) && (
            <button
              type="button"
              onClick={() => { setFrom(''); setTo(''); }}
              className="min-h-[40px] rounded-[10px] border border-[#cbd2dc] bg-white px-3 text-[13px] font-medium text-[#475569] hover:border-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
            >
              Semua tanggal
            </button>
          )}
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-[14px] border border-[#e8b4ae] bg-[#fbe8e5] px-4 py-3 text-[13px] text-[#a52b22]">
          {error}
        </p>
      ) : !productId ? (
        <section className="rounded-[14px] border border-[#e2e6ec] bg-white p-8">
          <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-center">
            <BookOpen className="h-6 w-6 text-[#8a94a3]" aria-hidden="true" />
            <p className="m-0 text-sm font-medium text-[#182230]">Pilih produk untuk melihat kartu stok</p>
            <p className="m-0 text-xs text-[#5a6675]">
              Setiap penerimaan, penjualan, opname, dan barang keluar tercatat sebagai satu baris mutasi.
            </p>
          </div>
        </section>
      ) : isLoading ? (
        <section className="flex items-center gap-2 rounded-[14px] border border-[#e2e6ec] bg-white p-8 text-[13px] text-[#5a6675]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat mutasi…
        </section>
      ) : data ? (
        <>
          <section className="rounded-[14px] border border-[#e2e6ec] bg-white p-4 lg:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="m-0 text-[15px] font-semibold text-[#182230]">{data.product.name}</h3>
                <p className="m-0 mt-1 text-xs text-[#5a6675]">
                  {data.product.sku}
                  {category ? ` · ${category}` : ''}
                  {selected?.rack ? ` · Rak ${selected.rack}` : ''}
                </p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <p className="m-0 text-xs text-[#5a6675]">
                  {`${data.pagination.total} mutasi`}
                </p>
                <button
                  type="button"
                  onClick={() => void exportMovements()}
                  disabled={data.pagination.total === 0 || isExporting}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[8px] border border-[#cbd2dc] bg-white px-2.5 text-xs font-semibold text-[#0f6d5f] hover:border-[#0f6d5f] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
                >
                  {isExporting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {isExporting ? 'Mengekspor…' : 'Ekspor CSV'}
                </button>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] px-3 py-2.5">
                <dt className="text-xs text-[#5a6675]">Saldo awal</dt>
                <dd className="m-0 mt-1 text-[15px] font-semibold tabular-nums text-[#182230]">{data.openingBalance}</dd>
              </div>
              <div className="rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] px-3 py-2.5">
                <dt className="text-xs text-[#5a6675]">Masuk</dt>
                <dd className="m-0 mt-1 text-[15px] font-semibold tabular-nums text-[#136b3f]">+{totals.in}</dd>
              </div>
              <div className="rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] px-3 py-2.5">
                <dt className="text-xs text-[#5a6675]">Keluar</dt>
                <dd className="m-0 mt-1 text-[15px] font-semibold tabular-nums text-[#a52b22]">−{totals.out}</dd>
              </div>
              <div className="rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] px-3 py-2.5">
                <dt className="text-xs text-[#5a6675]">Saldo akhir</dt>
                <dd className="m-0 mt-1 text-[15px] font-semibold tabular-nums text-[#182230]">
                  {data.openingBalance + totals.in - totals.out}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-[14px] border border-[#e2e6ec] bg-white">
            <div className="border-b border-[#e2e6ec] p-4 lg:p-5">
              <h2 className="m-0 text-[15px] font-semibold">Mutasi stok</h2>
            </div>
            {data.movements.length === 0 ? (
              <p className="p-8 text-center text-sm text-[#5a6675]">
                Belum ada mutasi. Penerimaan barang atau penjualan akan muncul di sini.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px]">
                  <thead>
                    <tr className="bg-[#f7f8fa] text-xs uppercase tracking-wider text-[#5a6675]">
                      <th scope="col" className="p-4 text-left lg:px-5">Waktu</th>
                      <th scope="col" className="p-4 text-left lg:px-5">Tipe</th>
                      <th scope="col" className="p-4 text-left lg:px-5">Referensi</th>
                      <th scope="col" className="p-4 text-left lg:px-5">Batch</th>
                      <th scope="col" className="p-4 text-right lg:px-5">Masuk</th>
                      <th scope="col" className="p-4 text-right lg:px-5">Keluar</th>
                      <th scope="col" className="p-4 text-right lg:px-5">Saldo</th>
                      <th scope="col" className="p-4 text-left lg:px-5">Catatan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.movements.map((movement) => (
                      <tr key={movement.id} className="border-b border-[#e2e6ec] last:border-b-0">
                        <td className="p-4 text-[13px] tabular-nums text-[#5a6675] lg:px-5">
                          {formatDateTime(movement.createdAt)}
                        </td>
                        <td className="p-4 lg:px-5">
                          <span className={cn(
                            'inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium',
                            movement.type === 'stock_out' || movement.type === 'anomaly'
                              ? 'bg-[#fbe8e5] text-[#a52b22]'
                              : movement.type === 'opname' || movement.type === 'opname_void'
                                ? 'bg-[#e8eef7] text-[#12507f]'
                                : movement.type === 'in'
                                  ? 'bg-[#e3f4e9] text-[#136b3f]'
                                  : 'bg-[#e2e6ec] text-[#5a6675]',
                          )}>
                            {MOVEMENT_TYPE_LABELS[movement.type] ?? movement.type}
                          </span>
                        </td>
                        <td className="p-4 text-[13px] tabular-nums text-[#5a6675] lg:px-5">
                          {movement.referenceNumber ?? '—'}
                        </td>
                        <td className="p-4 text-[13px] tabular-nums text-[#5a6675] lg:px-5">
                          {movement.batchNumber || '—'}
                        </td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#136b3f] lg:px-5">
                          {movement.qtyDelta > 0 ? `+${movement.qtyDelta}` : '—'}
                        </td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#a52b22] lg:px-5">
                          {movement.qtyDelta < 0 ? Math.abs(movement.qtyDelta) : '—'}
                        </td>
                        <td className="p-4 text-right text-[13px] font-semibold tabular-nums text-[#182230] lg:px-5">
                          {movement.balance}
                        </td>
                        <td className="p-4 text-xs text-[#5a6675] lg:px-5">
                          {movement.note || movement.userName || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <TablePagination
              page={data.pagination.page}
              pageSize={pageSize}
              total={data.pagination.total}
              totalPages={data.pagination.totalPages}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </section>
        </>
      ) : null}
    </div>
  );
}
