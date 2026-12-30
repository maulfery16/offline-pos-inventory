'use client';
/** Feature: master-supplier */

import { useEffect, useState, startTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, Loader2, Pencil, PlusCircle, Trash2, Truck } from 'lucide-react';

import { decodeSessionRole } from '@/core/auth/client';
import { useSuppliers } from '@/features/suppliers/hooks/useSuppliers';
import { SupplierFormDialog } from '@/features/suppliers/components/SupplierFormDialog';
import { SupplierDeleteDialog } from '@/features/suppliers/components/SupplierDeleteDialog';
import type { SupplierRow, SortField } from '@/features/suppliers/types';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select';
import { cn } from '@/shared/utils';

function SortIcon({
  col,
  activeCol,
  order,
}: {
  col: SortField;
  activeCol: SortField;
  order: 'asc' | 'desc';
}) {
  if (col !== activeCol) return null;
  const Icon = order === 'asc' ? ArrowUp : ArrowDown;
  return <Icon className="ml-1 inline h-3 w-3" aria-hidden="true" />;
}

export default function SupplierPage() {
  const router = useRouter();

  // --- Role guard -----------------------------------------------------------
  const [roleChecked, setRoleChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const role = decodeSessionRole();
    if (role !== 'admin' && role !== 'owner') {
      router.replace('/');
    } else {
      startTransition(() => setIsAdmin(true));
    }
    startTransition(() => setRoleChecked(true));
  }, [router]);

  // --- List state -----------------------------------------------------------
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(10);
  const [sort, setSort] = useState<SortField>('code');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');

  const { data, total, totalPages, isLoading, isError, refresh } = useSuppliers({
    q,
    page,
    pageSize,
    sort,
    order,
  });

  // --- Dialog state ---------------------------------------------------------
  const [formState, setFormState] = useState<{
    mode: 'create' | 'edit';
    record: SupplierRow | null;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SupplierRow | null>(null);

  const handleSort = (col: SortField) => {
    if (col === sort) {
      setOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSort(col);
      setOrder('asc');
    }
    setPage(1);
  };

  const startRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(page * pageSize, total);

  if (!roleChecked || !isAdmin) return null;

  return (
    <div className="grid gap-6">
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-5">
        {/* Header */}
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Truck className="mt-0.5 h-5 w-5 shrink-0 text-[#0f6d5f]" />
            <div>
              <h2 className="text-[15px] font-semibold text-[#182230]">
                Master Data Supplier
              </h2>
              <p className="mt-0.5 text-[12px] text-[#5a6675]">
                Kelola pemasok untuk penerimaan barang.
              </p>
            </div>
          </div>
          <button
            onClick={() => setFormState({ mode: 'create', record: null })}
            className="flex items-center gap-1.5 rounded-[10px] bg-[#0f6d5f] px-3 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 active:opacity-80"
          >
            <PlusCircle className="h-4 w-4" />
            Tambah Supplier
          </button>
        </div>

        <div className="grid gap-4">
          {/* Search */}
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Cari kode, nama, telepon, email…"
            className={cn(
              'h-9 w-full max-w-xs rounded-[8px] border border-[#e2e6ec] px-3 text-[13px] text-[#182230]',
              'placeholder:text-[#8a94a3] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
            )}
          />

          {isLoading && (
            <div className="flex items-center justify-center py-12 text-[#5a6675]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Memuat…
            </div>
          )}

          {isError && !isLoading && (
            <div className="rounded-[10px] border border-[#f3d4d2] bg-[#fff5f5] px-4 py-3 text-[13px] text-[#a52b22]">
              Gagal memuat data supplier. Periksa koneksi dan coba lagi.
            </div>
          )}

          {!isLoading && !isError && data.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
              <Truck className="h-10 w-10 text-[#c7cdd6]" />
              <p className="text-[13px] text-[#8a94a3]">
                {q
                  ? 'Tidak ada supplier yang cocok dengan pencarian.'
                  : 'Belum ada data supplier.'}
              </p>
              {q ? (
                <button
                  onClick={() => {
                    setQ('');
                    setPage(1);
                  }}
                  className="rounded-[8px] border border-[#e2e6ec] px-4 py-2 text-[13px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
                >
                  Reset Pencarian
                </button>
              ) : (
                <button
                  onClick={() => setFormState({ mode: 'create', record: null })}
                  className="rounded-[8px] border border-[#e2e6ec] px-4 py-2 text-[13px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
                >
                  Tambah supplier pertama
                </button>
              )}
            </div>
          )}

          {!isLoading && !isError && data.length > 0 && (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto sm:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead
                        className="cursor-pointer select-none text-[12px] whitespace-nowrap hover:text-[#0f6d5f] transition-colors"
                        onClick={() => handleSort('code')}
                      >
                        Kode
                        <SortIcon col="code" activeCol={sort} order={order} />
                      </TableHead>
                      <TableHead
                        className="cursor-pointer select-none text-[12px] hover:text-[#0f6d5f] transition-colors"
                        onClick={() => handleSort('name')}
                      >
                        Nama
                        <SortIcon col="name" activeCol={sort} order={order} />
                      </TableHead>
                      <TableHead className="text-[12px] whitespace-nowrap">Telepon</TableHead>
                      <TableHead className="text-[12px]">Email</TableHead>
                      <TableHead className="text-[12px]" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.map((supplier) => (
                      <TableRow key={supplier.id}>
                        <TableCell className="font-mono text-[13px] font-medium text-[#182230]">
                          {supplier.code}
                        </TableCell>
                        <TableCell className="text-[13px] font-medium text-[#182230]">
                          {supplier.name}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-[13px] tabular-nums text-[#5a6675]">
                          {supplier.phone || '-'}
                        </TableCell>
                        <TableCell className="text-[13px] text-[#5a6675]">
                          {supplier.email || '-'}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() =>
                                setFormState({ mode: 'edit', record: supplier })
                              }
                              className={cn(
                                'flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#5a6675] transition-colors',
                                'hover:border-[#0f6d5f] hover:text-[#0f6d5f]',
                              )}
                              aria-label={`Ubah ${supplier.name}`}
                            >
                              <Pencil className="h-3 w-3" />
                              Ubah
                            </button>
                            <button
                              onClick={() => setDeleteTarget(supplier)}
                              className={cn(
                                'flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#a52b22] transition-colors',
                                'hover:border-[#a52b22] hover:bg-[#fff5f5]',
                              )}
                              aria-label={`Hapus ${supplier.name}`}
                            >
                              <Trash2 className="h-3 w-3" />
                              Hapus
                            </button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile cards */}
              <ul className="list-none m-0 -mx-1 grid gap-0 divide-y divide-[#e2e6ec] border-t border-[#e2e6ec] p-0 sm:hidden">
                {data.map((supplier) => (
                  <li key={supplier.id} className="grid gap-2 px-1 py-4">
                    <div className="grid gap-0.5">
                      <p className="text-[11px] font-mono text-[#8a94a3]">{supplier.code}</p>
                      <p className="text-[14px] font-semibold leading-tight text-[#182230]">
                        {supplier.name}
                      </p>
                      {supplier.phone && (
                        <p className="text-[13px] tabular-nums text-[#5a6675]">
                          {supplier.phone}
                        </p>
                      )}
                      {supplier.email && (
                        <p className="truncate text-[12px] text-[#8a94a3]">
                          {supplier.email}
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={() => setFormState({ mode: 'edit', record: supplier })}
                        className="flex items-center gap-1.5 rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Ubah
                      </button>
                      <button
                        onClick={() => setDeleteTarget(supplier)}
                        className="flex items-center gap-1.5 rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#a52b22] hover:border-[#a52b22] hover:bg-[#fff5f5] transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              {/* Pagination */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[12px] text-[#8a94a3]">
                  Menampilkan {startRow}–{endRow} dari {total} data
                </p>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <div className="flex items-center gap-2 text-[12px] text-[#5a6675]">
                    <span>Baris</span>
                    <Select
                      value={String(pageSize)}
                      onValueChange={(v) => {
                        setPageSize(Number(v) as 10 | 25 | 50);
                        setPage(1);
                      }}
                    >
                      <SelectTrigger
                        aria-label="Jumlah baris per halaman"
                        className="h-9 min-h-0 w-20 rounded-[7px] text-[13px]"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[10, 25, 50].map((n) => (
                          <SelectItem key={n} value={String(n)}>
                            {n}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <span className="hidden h-4 w-px bg-[#e2e6ec] sm:block" aria-hidden="true" />
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page <= 1}
                      className="rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      ← Sebelumnya
                    </button>
                    <span className="text-[12px] tabular-nums text-[#5a6675]">
                      {page} / {totalPages}
                    </span>
                    <button
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page >= totalPages}
                      className="rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Berikutnya →
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <SupplierFormDialog
        mode={formState?.mode ?? 'create'}
        open={formState !== null}
        onOpenChange={(open) => {
          if (!open) setFormState(null);
        }}
        record={formState?.record ?? null}
        onSuccess={refresh}
      />

      <SupplierDeleteDialog
        supplier={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onSuccess={refresh}
      />
    </div>
  );
}
