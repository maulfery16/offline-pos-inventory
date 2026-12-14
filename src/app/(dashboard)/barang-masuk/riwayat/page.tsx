'use client';
/** Feature: master-supplier — barang masuk receipt history */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, History, Loader2, PackageSearch } from 'lucide-react';

import { apiFetch, decodeSessionRole, decodeSessionToken, getSessionToken } from '@/core/auth/client';
import { InboundReceiptDetailDialog } from '@/features/inventory/components/InboundReceiptDetailDialog';
import type { InboundReceipt } from '@/features/inventory/types';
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
import { formatDate, formatIDR } from '@/shared/utils';

export default function RiwayatBarangMasukPage() {
  const router = useRouter();

  // --- Role guard -----------------------------------------------------------
  const [roleChecked, setRoleChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const currentBranchId =
    decodeSessionToken<{ branchId?: string }>(getSessionToken() ?? '')?.branchId ?? '';
  const [branches, setBranches] = useState<Array<{ id: string; name: string; code: string }>>([]);
  const [scopeBranch, setScopeBranch] = useState(currentBranchId);

  useEffect(() => {
    const role = decodeSessionRole();
    if (role === 'admin' || role === 'owner') {
      setIsAdmin(true);
      setIsOwner(role === 'owner');
    } else {
      router.replace('/');
    }
    setRoleChecked(true);
  }, [router]);

  useEffect(() => {
    if (!isOwner) return;
    apiFetch('/api/branches')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('failed'))))
      .then((json: { data?: Array<{ id: string; name: string; code: string }> }) =>
        setBranches(json.data ?? []),
      )
      .catch(() => setBranches([]));
  }, [isOwner]);

  // --- List state -----------------------------------------------------------
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(10);
  const [data, setData] = useState<InboundReceipt[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);

  const [detail, setDetail] = useState<InboundReceipt | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q), 300);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    setIsLoading(true);
    setIsError(false);

    const qs = new URLSearchParams({
      q: debouncedQ,
      page: String(page),
      pageSize: String(pageSize),
    });
    if (isOwner && scopeBranch) qs.set('branchId', scopeBranch);

    apiFetch(`/api/inbound/receipts?${qs.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{
          data: InboundReceipt[];
          total: number;
          totalPages: number;
        }>;
      })
      .then((json) => {
        if (cancelled) return;
        setData(json.data);
        setTotal(json.total);
        setTotalPages(json.totalPages);
      })
      .catch(() => {
        if (cancelled) return;
        setIsError(true);
        setData([]);
        setTotal(0);
        setTotalPages(0);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedQ, page, pageSize, isAdmin, isOwner, scopeBranch]);

  const startRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(page * pageSize, total);

  if (!roleChecked || !isAdmin) return null;

  return (
    <div className="grid gap-6">
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-5">
        {/* Header */}
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <History className="mt-0.5 h-5 w-5 shrink-0 text-[#0f6d5f]" />
            <div>
              <h2 className="text-[15px] font-semibold text-[#182230]">
                Riwayat Barang Masuk
              </h2>
              <p className="mt-0.5 text-[12px] text-[#5a6675]">
                Penerimaan yang sudah disimpan beserta supplier dan fakturnya.
              </p>
            </div>
          </div>
          <Link
            href="/barang-masuk"
            className="flex items-center gap-1.5 rounded-[10px] border border-[#e2e6ec] px-3 py-2 text-[13px] font-medium text-[#5a6675] transition-colors hover:border-[#0f6d5f] hover:text-[#0f6d5f]"
          >
            <ArrowLeft className="h-4 w-4" />
            Catat Penerimaan
          </Link>
        </div>

        <div className="grid gap-4">
          {/* Search + branch filter */}
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nomor faktur atau supplier…"
              className={cn(
                'h-9 w-full max-w-xs rounded-[8px] border border-[#e2e6ec] px-3 text-[13px] text-[#182230]',
                'placeholder:text-[#8a94a3] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
              )}
            />
            {isOwner && (
              <Select
                value={scopeBranch || 'all'}
                onValueChange={(value) => { setScopeBranch(value); setPage(1); }}
              >
                <SelectTrigger aria-label="Filter cabang" className="h-9 w-[220px] text-[13px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua cabang</SelectItem>
                  {branches.map((branch) => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name} · {branch.code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {isLoading && (
            <div className="flex items-center justify-center py-12 text-[#5a6675]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Memuat…
            </div>
          )}

          {isError && !isLoading && (
            <div className="rounded-[10px] border border-[#f3d4d2] bg-[#fff5f5] px-4 py-3 text-[13px] text-[#a52b22]">
              Gagal memuat riwayat penerimaan. Periksa koneksi dan coba lagi.
            </div>
          )}

          {!isLoading && !isError && data.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
              <PackageSearch className="h-10 w-10 text-[#c7cdd6]" />
              <p className="text-[13px] text-[#8a94a3]">
                {q
                  ? 'Tidak ada penerimaan yang cocok dengan pencarian.'
                  : 'Belum ada riwayat penerimaan barang.'}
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
                <Link
                  href="/barang-masuk"
                  className="rounded-[8px] border border-[#e2e6ec] px-4 py-2 text-[13px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
                >
                  Catat penerimaan pertama
                </Link>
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
                      <TableHead className="text-[12px] whitespace-nowrap">Tanggal</TableHead>
                      <TableHead className="text-[12px]">Faktur</TableHead>
                      <TableHead className="text-[12px]">Supplier</TableHead>
                      <TableHead className="text-[12px]">Gudang</TableHead>
                      <TableHead className="text-[12px] whitespace-nowrap">Baris</TableHead>
                      <TableHead className="text-[12px] text-right whitespace-nowrap">
                        Total HPP
                      </TableHead>
                      <TableHead className="text-[12px]" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.map((receipt) => (
                      <TableRow key={receipt.id}>
                        <TableCell className="whitespace-nowrap text-[13px] text-[#182230]">
                          {formatDate(receipt.receivedDate)}
                        </TableCell>
                        <TableCell className="font-mono text-[13px] text-[#182230]">
                          {receipt.invoiceNumber}
                        </TableCell>
                        <TableCell className="text-[13px]">
                          <p className="m-0 font-medium text-[#182230]">
                            {receipt.supplier.name}
                          </p>
                          <p className="m-0 font-mono text-[11px] text-[#8a94a3]">
                            {receipt.supplier.code}
                          </p>
                        </TableCell>
                        <TableCell className="text-[13px] text-[#5a6675]">
                          {receipt.branch.name}
                          <span className="block text-[11px]">{receipt.userName ?? 'Admin'}</span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-[13px] tabular-nums text-[#5a6675]">
                          {receipt.lineCount} baris · {receipt.totalQty} unit
                        </TableCell>
                        <TableCell className="text-right text-[13px] tabular-nums text-[#182230]">
                          {formatIDR(receipt.totalHpp)}
                        </TableCell>
                        <TableCell className="text-right">
                          <button
                            onClick={() => setDetail(receipt)}
                            className="rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#5a6675] transition-colors hover:border-[#0f6d5f] hover:text-[#0f6d5f]"
                            aria-label={`Detail faktur ${receipt.invoiceNumber}`}
                          >
                            Detail
                          </button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile cards */}
              <ul className="m-0 -mx-1 grid list-none divide-y divide-[#e2e6ec] border-t border-[#e2e6ec] p-0 sm:hidden">
                {data.map((receipt) => (
                  <li key={receipt.id} className="grid gap-2 px-1 py-4">
                    <div className="grid gap-0.5">
                      <p className="text-[11px] font-mono text-[#8a94a3]">
                        {receipt.invoiceNumber}
                      </p>
                      <p className="text-[14px] font-semibold leading-tight text-[#182230]">
                        {receipt.supplier.name}
                      </p>
                      <p className="text-[12px] text-[#5a6675]">
                        {formatDate(receipt.receivedDate)} · {receipt.branch.name} · {receipt.userName ?? 'Admin'}
                      </p>
                      <p className="text-[12px] tabular-nums text-[#5a6675]">
                        {receipt.lineCount} baris · {receipt.totalQty} unit ·{' '}
                        <strong className="text-[#182230]">{formatIDR(receipt.totalHpp)}</strong>
                      </p>
                    </div>
                    <div>
                      <button
                        onClick={() => setDetail(receipt)}
                        className="rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] transition-colors hover:border-[#0f6d5f] hover:text-[#0f6d5f]"
                      >
                        Lihat detail
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              {/* Pagination */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[12px] text-[#8a94a3]">
                  Menampilkan {startRow}–{endRow} dari {total} penerimaan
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

      <InboundReceiptDetailDialog receipt={detail} onClose={() => setDetail(null)} />
    </div>
  );
}
