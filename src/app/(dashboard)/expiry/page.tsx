'use client';
import { useState, useEffect, startTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldAlert, ArrowDownNarrowWide, Lock, Bell, Calculator, History } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/components/ui/select';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';
import { cn } from '@/shared/utils';
import { notifyInventoryChanged } from '@/features/inventory/events';
import { apiFetch, getTenantInfo } from '@/core/auth/client';
import { formatIDR } from '@/shared/utils';
import { toast } from 'sonner';
import { ExportMenu } from '@/shared/components/ExportMenu';
import type { ExportFormat } from '@/shared/export/browser';
import { useExportDocument } from '@/shared/export/useExportDocument';
import { fetchAllExpiryExportData } from '@/features/inventory/expiryRows';
import { buildExpiryExport } from '@/features/inventory/expiryExport';
import {
  expiryDateOnly,
  expiryDaysLeft,
  expiryStatus,
  type ExpiryStatusKey,
} from '@/features/inventory/expiryDisplay';

interface Batch {
  id: string;
  sku: string;
  name: string;
  batch: string;
  expiry: string;
  branch: string;
  qty: number;
  cost: number;
  blocked: boolean;
  action: string | null;
}

interface ExpiryApiBatch {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  batchNumber: string | null;
  expiryDate: string;
  currentQty: number;
  unitCost: number;
  isBlocked: boolean;
}

type BucketKey = 'expired' | '7' | '14' | '30' | 'later';
type BucketSummary = { count: number; qty: number; value: number };

interface ExpiryResponse {
  data: ExpiryApiBatch[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  summary: { totalBatches: number; buckets: Record<BucketKey, BucketSummary> };
  blockedBatches: Array<{
    id: string;
    productName: string;
    batchNumber: string | null;
    currentQty: number;
  }>;
  blockedPagination: { page: number; limit: number; total: number; totalPages: number };
}

const STATUS_CHIP: Record<ExpiryStatusKey, string> = {
  blocked: 'bg-[#101828] text-white',
  critical: 'bg-[#fbe8e5] text-[#a52b22]',
  last_day: 'bg-[#fbe8e5] text-[#a52b22]',
  priority: 'bg-[#fbe8e5] text-[#a52b22]',
  attention: 'bg-[#fdf0da] text-[#8a5300]',
  normal: 'bg-[#e3f4e9] text-[#136b3f]',
  unknown: 'bg-[#f7f8fa] text-[#5a6675]',
};

type Range = '7' | '14' | '30' | 'all';
type Sort = 'fefo' | 'latest' | 'value';

export default function ExpiryPage() {
  const router = useRouter();

  // Branch name from device registration — all batches on this device belong
  // to the same branch, so a single lookup is sufficient.
  const branchName = getTenantInfo()?.branchName ?? 'Cabang';

  // Expiry status must advance on a device left open for days.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 60 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);
  const daysLeft = (iso: string) => expiryDaysLeft(iso, now);

  const [range, setRange] = useState<Range>('30');
  const [sort, setSort] = useState<Sort>('fefo');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [blockedPage, setBlockedPage] = useState(1);
  const [blockedPageSize, setBlockedPageSize] = useState<PageSize>(10);
  const [data, setData] = useState<ExpiryResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [pendingBlock, setPendingBlock] = useState<Set<string>>(new Set());
  const [log, setLog] = useState<string[]>([]);
  const { exporting, run } = useExportDocument();

  useEffect(() => {
    startTransition(() => setPage(1));
  }, [range, sort]);

  useEffect(() => {
    const controller = new AbortController();
    startTransition(() => {
      setIsLoading(true);
      setError(null);
    });
    const params = new URLSearchParams({
      page: String(page),
      limit: String(pageSize),
      range,
      sort,
      blockedPage: String(blockedPage),
      blockedLimit: String(blockedPageSize),
    });
    apiFetch(`/api/inventory/expiry?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('Gagal memuat data kedaluwarsa');
        return res.json() as Promise<ExpiryResponse>;
      })
      .then((json) => {
        setData(json);
        if (json.blockedPagination.page > json.blockedPagination.totalPages) {
          setBlockedPage(json.blockedPagination.totalPages);
        }
      })
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Gagal memuat data kedaluwarsa');
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [page, pageSize, range, sort, blockedPage, blockedPageSize, tick]);

  const refetch = () => setTick((value) => value + 1);

  const exportReport = (format: ExportFormat) =>
    run(format, async () => {
      const snapshotRange = range;
      const snapshotSort = sort;
      const { rows, blocked } = await fetchAllExpiryExportData({
        range: snapshotRange,
        sort: snapshotSort,
      });
      return buildExpiryExport({
        branchName,
        range: snapshotRange,
        sort: snapshotSort,
        rows,
        blocked,
      });
    });

  const batches: Batch[] = (data?.data ?? []).map((b) => ({
    id: b.id,
    sku: b.sku,
    name: b.productName ?? b.batchNumber ?? 'Produk',
    batch: b.batchNumber ?? '',
    expiry: expiryDateOnly(b.expiryDate) ?? b.expiryDate,
    branch: branchName,
    qty: b.currentQty,
    cost: b.unitCost,
    blocked: b.isBlocked,
    action: b.isBlocked ? 'blocked' : null,
  }));
  const sortedBatches = batches;
  const pagination = data?.pagination ?? { page: 1, limit: pageSize, total: 0, totalPages: 1 };
  const blockedPagination = data?.blockedPagination ?? {
    page: 1,
    limit: blockedPageSize,
    total: 0,
    totalPages: 1,
  };
  const summary = data?.summary;
  const bucketDefs: Array<{ key: BucketKey; label: string; tone: 'danger' | 'warn' | 'calm' }> = [
    { key: 'expired', label: 'Kedaluwarsa', tone: 'danger' },
    { key: '7', label: '≤7 hari', tone: 'danger' },
    { key: '14', label: '8–14 hari', tone: 'warn' },
    { key: '30', label: '15–30 hari', tone: 'warn' },
    { key: 'later', label: '>30 hari', tone: 'calm' },
  ];
  const getStatus = (batch: Batch) => {
    const status = expiryStatus(batch.blocked, daysLeft(batch.expiry));
    return { chip: STATUS_CHIP[status.key], text: status.label };
  };
  const setBatchBlocked = async (id: string, blocked: boolean) => {
    if (pendingBlock.has(id)) return;
    const batch = batches.find((b) => b.id === id);
    setPendingBlock((prev) => new Set(prev).add(id));
    try {
      const res = await apiFetch(`/api/inventory/batches/${id}/block`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blocked }),
      });
      if (!res.ok) {
        const errorData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errorData.error ?? 'Gagal mengubah status blokir');
      }
      refetch();
      notifyInventoryChanged();
      if (batch) {
        setLog((prev) => [
          `${batch.name} batch ${batch.batch} ${blocked ? 'diblokir' : 'dibuka kembali'}.`,
          ...prev.slice(0, 3),
        ]);
      }
      toast.success(blocked ? 'Batch diblokir dari kasir.' : 'Blokir batch dibuka.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status blokir');
    } finally {
      setPendingBlock((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleBlock = (id: string) => void setBatchBlocked(id, true);
  const handleUnblock = (id: string) => void setBatchBlocked(id, false);
  const handleReturn = (id: string) => {
    // The write-off form owns supplier returns; send the batch there.
    router.push(`/inventory/stock-out?batch=${encodeURIComponent(id)}&reason=return_supplier`);
  };
  const chartData = bucketDefs.map((bucket) => ({
    label: bucket.label,
    tone: bucket.tone,
    count: summary?.buckets[bucket.key]?.count ?? 0,
  }));
  const maxCount = Math.max(1, ...chartData.map((d) => d.count));
  const blockedList = (data?.blockedBatches ?? []).map((b) => ({
    id: b.id,
    name: b.productName ?? b.batchNumber ?? 'Produk',
    batch: b.batchNumber ?? '',
    qty: b.currentQty,
  }));
  return (
    <div className="grid gap-6 min-w-0 [&>*]:min-w-0">
      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-[14px] border border-[#e8b4ae] bg-[#fbe8e5] px-4 py-3 text-[13px] text-[#a52b22]">
          <span>{error}</span>
          <button type="button" onClick={refetch} className="rounded-[8px] border border-[#a52b22] px-3 py-1.5 text-xs font-semibold hover:bg-white/60">Coba lagi</button>
        </div>
      )}

      {/* Bucket Cards + Notice */}
      <section className="grid gap-3">
        <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3">
          {bucketDefs.map((bucket) => {
            const bucketSummary = summary?.buckets[bucket.key] ?? { count: 0, qty: 0, value: 0 };
            return (
              <button
                key={bucket.key}
                type="button"
                onClick={() => setRange(bucket.key === 'expired' || bucket.key === '7' ? '7' : bucket.key === '14' ? '14' : bucket.key === '30' ? '30' : 'all')}
                className={cn(
                  'grid gap-1.5 p-4 text-left border rounded-[14px] bg-white cursor-pointer transition-all',
                  (range === '7' && (bucket.key === 'expired' || bucket.key === '7')) ||
                  (range === '14' && bucket.key === '14') ||
                  (range === '30' && bucket.key === '30') ||
                  (range === 'all' && bucket.key === 'later')
                    ? 'border-[#0f6d5f] shadow-[0_0_0_2px_#e2f2ee]'
                    : 'border-[#e2e6ec]'
                )}
              >
                <span className="flex items-center justify-between text-xs text-[#5a6675]">
                  <span>{bucket.label}</span>
                  <span className={cn(
                    'px-2 py-0.5 rounded-full text-xs font-medium',
                    bucket.tone === 'danger' ? 'bg-[#fbe8e5] text-[#a52b22]' :
                    bucket.tone === 'warn' ? 'bg-[#fdf0da] text-[#8a5300]' :
                    'bg-[#e3f4e9] text-[#136b3f]'
                  )}>
                    {bucketSummary.count} batch
                  </span>
                </span>
                <span className="text-2xl font-bold tabular-nums">{formatIDR(bucketSummary.value)}</span>
                <span className={cn('text-xs', bucket.tone === 'danger' ? 'text-[#a52b22]' : 'text-[#5a6675]')}>
                  {bucketSummary.qty} unit pada {bucketSummary.count} batch
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex gap-2 p-3 rounded-[10px] bg-[#e8eef7] text-[#12507f] text-xs">
          <ShieldAlert className="w-4 h-4 flex-none" />
          <span>Kasir otomatis menolak pemindaian bila seluruh batch SKU sudah kedaluwarsa atau diblokir. Batch dengan kedaluwarsa terdekat selalu diambil lebih dulu.</span>
        </div>
      </section>
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_minmax(280px,330px)] gap-6 items-start">
        <div className="grid gap-6 min-w-0 [&>*]:min-w-0">
          {/* Chart */}
          <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
              <h2 className="m-0 text-[15px] font-semibold">Sebaran batch per rentang kedaluwarsa</h2>
              <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#e3f4e9] text-[#136b3f]">{summary?.totalBatches ?? 0} batch terdaftar</span>
            </div>
            <div className="p-4 lg:p-5">
              <div
                className="grid grid-cols-5 gap-3 items-end h-[200px] p-3 rounded-[10px] bg-[#f7f8fa]"
                role="img"
                aria-label={`Diagram batang sebaran batch per rentang kedaluwarsa. ${chartData.map((d) => `${d.label} ${d.count} batch`).join(', ')}.`}
              >
                {chartData.map((d, i) => (
                  <div key={i} className="grid items-end justify-items-center gap-2 h-full">
                    <span className="text-xs font-semibold tabular-nums">{d.count}</span>
                    <span
                      className={cn(
                        'w-full max-w-[64px] rounded-t-[6px]',
                        d.tone === 'danger' ? 'bg-[#c25043]' : d.tone === 'warn' ? 'bg-[#d99b2b]' : 'bg-[#12507f]'
                      )}
                      style={{ height: `${Math.max(6, Math.round((d.count / maxCount) * 130))}px` }}
                    />
                    <span className="text-xs text-[#5a6675] text-center">{d.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>
          {/* Table */}
          <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
              <h2 className="m-0 text-[15px] font-semibold">Batch menurut urutan FEFO</h2>
              <div className="flex items-center gap-2">
                <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#e8eef7] text-[#12507f]">{pagination.total} batch</span>
                <ExportMenu
                  onExport={exportReport}
                  disabled={!data || isLoading || Boolean(error)}
                  busy={exporting !== null}
                />
              </div>
            </div>
            <div className="p-4 lg:p-5 grid gap-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex flex-wrap gap-1 p-1 bg-[#f7f8fa] rounded-[10px]" role="group">
                  {[
                    { key: '7' as Range, label: '≤7 hari' },
                    { key: '14' as Range, label: '≤14 hari' },
                    { key: '30' as Range, label: '≤30 hari' },
                    { key: 'all' as Range, label: 'Semua batch' },
                  ].map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => setRange(r.key)}
                      aria-pressed={range === r.key}
                      className={cn(
                        'min-h-[36px] px-3 text-[13px] font-medium rounded-[6px] cursor-pointer transition-colors',
                        range === r.key ? 'bg-white text-[#182230] font-semibold shadow-sm' : 'text-[#5a6675]'
                      )}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-[13px] text-[#5a6675]">
                  Urutkan
                  <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
                    <SelectTrigger className="min-h-[40px] w-auto px-2.5 text-[13px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="fefo">FEFO (terdekat dulu)</SelectItem>
                      <SelectItem value="latest">Kedaluwarsa terbaru</SelectItem>
                      <SelectItem value="value">Nilai HPP terbesar</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[660px] text-[13px]">
                  <thead>
                    <tr className="text-xs uppercase tracking-wider text-[#5a6675] bg-[#f7f8fa]">
                      <th scope="col" className="text-left p-2.5 w-[21%]">Barang</th>
                      <th scope="col" className="text-left p-2.5 w-[9%]">No. batch</th>
                      <th scope="col" className="text-left p-2.5 w-[13%]">Kedaluwarsa</th>
                      <th scope="col" className="text-right p-2.5 w-[10%]">Sisa hari</th>
                      <th scope="col" className="text-left p-2.5 w-[11%]">Cabang</th>
                      <th scope="col" className="text-right p-2.5 w-[7%]">Stok batch</th>
                      <th scope="col" className="text-right p-2.5 w-[10%]">Nilai HPP</th>
                      <th scope="col" className="text-left p-2.5 w-[9%]">Status</th>
                      <th scope="col" className="text-left p-2.5 w-[10%]">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoading && sortedBatches.length === 0 && (
                      <tr><td colSpan={9} className="p-8 text-left text-sm text-[#5a6675] sm:text-center">Memuat data batch…</td></tr>
                    )}
                    {sortedBatches.map((batch) => {
                      const days = daysLeft(batch.expiry);
                      const status = getStatus(batch);
                      const isBlocked = batch.blocked;
                      const isPending = pendingBlock.has(batch.id);
                      return (
                        <tr key={batch.id} className="border-b border-[#e2e6ec]">
                          <td className="p-2.5">
                            <span className="font-semibold">{batch.name}</span>
                            <span className="block text-xs text-[#5a6675] font-mono">{batch.sku}</span>
                          </td>
                          <td className="p-2.5">{batch.batch}</td>
                          <td className="p-2.5">
                            {new Date(batch.expiry + 'T00:00:00').toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </td>
                          <td className={cn('p-2.5 text-right tabular-nums', days !== null && days <= 7 ? 'text-[#a52b22] font-semibold' : '')}>
                            {days === null ? '—' : days < 0 ? `Lewat ${Math.abs(days)} hari` : days === 0 ? 'Hari ini' : `${days} hari`}
                          </td>
                          <td className="p-2.5">{batch.branch}</td>
                          <td className="p-2.5 text-right tabular-nums">{batch.qty}</td>
                          <td className="p-2.5 text-right tabular-nums">{formatIDR(batch.qty * batch.cost)}</td>
                          <td className="p-2.5">
                            <span className={cn('px-2 py-1 rounded-full text-xs font-medium', status.chip)}>
                              {status.text}
                            </span>
                          </td>
                          <td className="p-2.5">
                            <div className="flex flex-wrap gap-1">
                              <button
                                type="button"
                                onClick={() => handleReturn(batch.id)}
                                className="min-h-[36px] px-2 text-xs font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#0f6d5f] cursor-pointer"
                              >
                                Retur
                              </button>
                              <button
                                type="button"
                                onClick={() => isBlocked ? handleUnblock(batch.id) : handleBlock(batch.id)}
                                disabled={isPending}
                                className={cn(
                                  'min-h-[36px] px-2 text-xs font-semibold rounded-[10px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
                                  isBlocked
                                    ? 'bg-white border border-[#cbd2dc] hover:border-[#0f6d5f]'
                                    : 'bg-white border border-[#e0aca6] text-[#a52b22] hover:bg-[#fbe8e5]'
                                )}
                              >
                                {isPending ? 'Menyimpan…' : isBlocked ? 'Buka blokir' : 'Blokir'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!isLoading && sortedBatches.length === 0 && (
                <p className="p-6 text-center text-sm text-[#5a6675]">Tidak ada batch pada rentang ini. Coba perluas rentang kedaluwarsa.</p>
              )}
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
          </section>
        </div>
        {/* Sidebar */}
        <aside className="grid gap-4 content-start">
          <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-4 lg:p-5 border-b border-[#e2e6ec]">
              <h2 className="m-0 text-[15px] font-semibold">Aturan FEFO aktif</h2>
            </div>
            <div className="p-4 lg:p-5">
              <ul className="grid gap-2 list-none m-0 p-0">
                {[
                  { icon: <ArrowDownNarrowWide className="w-4 h-4" />, text: 'Batch dengan tanggal kedaluwarsa paling dekat dipotong lebih dulu saat penjualan.' },
                  { icon: <Lock className="w-4 h-4" />, text: 'Batch kedaluwarsa tidak dipotong FEFO. Blokir manual juga menolak batch di kasir dan server.' },
                  { icon: <Bell className="w-4 h-4" />, text: 'Peringatan dikirim pada 7, 14 dan 30 hari sebelum kedaluwarsa.' },
                  { icon: <Calculator className="w-4 h-4" />, text: 'Laba kotor dihitung dari HPP batch yang benar-benar terjual.' },
                ].map((rule, i) => (
                  <li key={i} className="flex gap-2 p-3 rounded-[10px] bg-[#f7f8fa] text-xs text-[#5a6675]">
                    <span className="flex-none">{rule.icon}</span>
                    <span>{rule.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
          <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
              <h2 className="m-0 text-[15px] font-semibold">Diblokir dari kasir</h2>
              <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#101828] text-white">{blockedPagination.total} SKU</span>
            </div>
            <div className="p-4 lg:p-5">
              {blockedList.length === 0 ? (
                <p className="text-sm text-[#5a6675]">Tidak ada SKU yang diblokir saat ini.</p>
              ) : (
                <ul className="grid gap-2 list-none m-0 p-0">
                  {blockedList.map((batch) => (
                    <li key={batch.id} className="flex items-center justify-between gap-2 p-3 border border-[#e2e6ec] rounded-[10px]">
                      <div>
                        <strong className="text-[13px]">{batch.name}</strong>
                        <p className="m-0 text-xs text-[#5a6675]">{batch.batch} · {batch.qty} unit di kasir ditolak</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUnblock(batch.id)}
                        disabled={pendingBlock.has(batch.id)}
                        className="min-h-[36px] px-2 text-xs font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#0f6d5f] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {pendingBlock.has(batch.id) ? 'Menyimpan…' : 'Buka'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {blockedPagination.total > 0 && (
              <TablePagination
                page={blockedPagination.page}
                pageSize={blockedPageSize}
                total={blockedPagination.total}
                totalPages={blockedPagination.totalPages}
                onPageChange={setBlockedPage}
                onPageSizeChange={(size) => {
                  setBlockedPageSize(size);
                  setBlockedPage(1);
                }}
              />
            )}
          </section>
          <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-4 lg:p-5 border-b border-[#e2e6ec]">
              <h2 className="m-0 text-[15px] font-semibold">Peringatan terbaru</h2>
            </div>
            <div className="p-4 lg:p-5">
              <ul className="grid gap-2 list-none m-0 p-0">
                {log.map((entry, i) => (
                  <li key={i} className="flex gap-2 p-3 rounded-[10px] bg-[#f7f8fa] text-xs text-[#5a6675]">
                    <History className="w-4 h-4 flex-none" />
                    <span>{entry}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
