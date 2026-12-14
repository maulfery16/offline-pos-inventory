'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react';

import { apiFetch, decodeSessionRole } from '@/core/auth/client';
import { useOnlineStatus } from '@/shared/hooks';
import { formatIDR } from '@/shared/utils';

interface ReportRow {
  productId: string;
  productName: string;
  sku: string;
  openingQty: number;
  inQty: number;
  outQty: number;
  closingQty: number;
  inValue: number;
  outValue: number;
}

interface ReportData {
  from: string;
  to: string;
  summary: {
    inQty: number;
    outQty: number;
    inValue: number;
    outValue: number;
    productCount: number;
    currentQty: number;
    currentValue: number;
  };
  rows: ReportRow[];
}

const todayInput = (): string => {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const monthStart = (): string => `${todayInput().slice(0, 8)}01`;

export default function LaporanPersediaanPage() {
  const router = useRouter();
  const isOnline = useOnlineStatus();
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    const role = decodeSessionRole();
    if (role === 'admin' || role === 'owner') setIsAdmin(true);
    else router.replace('/inventaris');
  }, [router]);

  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayInput);
  const [data, setData] = useState<ReportData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await apiFetch(
        `/api/reports/inventory?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      );
      if (!res.ok) throw new Error('failed');
      setData((await res.json()) as ReportData);
    } catch {
      setData(null);
      setError(
        isOnline
          ? 'Laporan tidak bisa dimuat. Coba lagi.'
          : 'Laporan persediaan membutuhkan koneksi internet.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [from, to, isOnline]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (!isAdmin) return null;

  return (
    <div className="grid gap-6">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/inventaris"
            className="inline-flex items-center gap-1 rounded-[6px] text-xs font-medium text-[#5a6675] hover:text-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Inventaris
          </Link>
          <h2 className="m-0 mt-2 text-[15px] font-semibold text-[#182230]">Laporan persediaan</h2>
          <p className="m-0 mt-1 text-[13px] text-[#5a6675]">
            Rekap mutasi per produk: saldo awal, masuk, keluar, dan saldo akhir menurut tanggal dokumen.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={isLoading}
          className="inline-flex min-h-[38px] items-center gap-2 rounded-[10px] border border-[#cbd2dc] bg-white px-3 text-[13px] font-medium text-[#475569] hover:border-[#0f6d5f] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
        >
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
          Muat ulang
        </button>
      </section>

      <section className="rounded-[14px] border border-[#e2e6ec] bg-white p-4 lg:p-5">
        <div className="flex flex-wrap items-end gap-3">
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
          <button
            type="button"
            onClick={() => void load()}
            disabled={isLoading || !from || !to}
            className="inline-flex min-h-[40px] items-center rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
          >
            Tampilkan
          </button>
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-[14px] border border-[#e8b4ae] bg-[#fbe8e5] px-4 py-3 text-[13px] text-[#a52b22]">
          {error}
        </p>
      ) : isLoading && !data ? (
        <section className="flex items-center gap-2 rounded-[14px] border border-[#e2e6ec] bg-white p-8 text-[13px] text-[#5a6675]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat laporan…
        </section>
      ) : data ? (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-4">
              <span className="text-xs text-[#5a6675]">Masuk ({data.from} – {data.to})</span>
              <p className="m-0 mt-1 text-xl font-bold tabular-nums text-[#136b3f]">+{data.summary.inQty}</p>
              <span className="text-xs tabular-nums text-[#5a6675]">{formatIDR(data.summary.inValue)}</span>
            </div>
            <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-4">
              <span className="text-xs text-[#5a6675]">Keluar</span>
              <p className="m-0 mt-1 text-xl font-bold tabular-nums text-[#a52b22]">−{data.summary.outQty}</p>
              <span className="text-xs tabular-nums text-[#5a6675]">{formatIDR(data.summary.outValue)}</span>
            </div>
            <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-4">
              <span className="text-xs text-[#5a6675]">Stok saat ini</span>
              <p className="m-0 mt-1 text-xl font-bold tabular-nums text-[#182230]">{data.summary.currentQty}</p>
              <span className="text-xs tabular-nums text-[#5a6675]">{data.summary.productCount} produk bergerak</span>
            </div>
            <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-4">
              <span className="text-xs text-[#5a6675]">Nilai persediaan (HPP)</span>
              <p className="m-0 mt-1 text-xl font-bold tabular-nums text-[#182230]">{formatIDR(data.summary.currentValue)}</p>
              <span className="text-xs text-[#5a6675]">Semua batch aktif</span>
            </div>
          </section>

          <section className="rounded-[14px] border border-[#e2e6ec] bg-white">
            <div className="border-b border-[#e2e6ec] p-4 lg:p-5">
              <h2 className="m-0 text-[15px] font-semibold">Rekap per produk</h2>
              <p className="m-0 mt-1 text-xs text-[#5a6675]">
                Klik nama produk untuk membuka kartu stok.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[840px]">
                <thead>
                  <tr className="bg-[#f7f8fa] text-xs uppercase tracking-wider text-[#5a6675]">
                    <th scope="col" className="p-4 text-left lg:px-5">Produk</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Awal</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Masuk</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Keluar</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Akhir</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Nilai masuk</th>
                    <th scope="col" className="p-4 text-right lg:px-5">Nilai keluar</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-sm text-[#5a6675]">
                        Tidak ada mutasi pada rentang ini.
                      </td>
                    </tr>
                  ) : (
                    data.rows.map((row) => (
                      <tr key={row.productId} className="border-b border-[#e2e6ec] last:border-b-0">
                        <td className="p-4 lg:px-5">
                          <Link
                            href={`/inventaris/kartu-stok?product=${encodeURIComponent(row.productId)}`}
                            className="text-[13px] font-semibold text-[#0f6d5f] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] rounded-[4px]"
                          >
                            {row.productName}
                          </Link>
                          <p className="m-0 mt-0.5 text-xs text-[#5a6675]">{row.sku}</p>
                        </td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#5a6675] lg:px-5">{row.openingQty}</td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#136b3f] lg:px-5">+{row.inQty}</td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#a52b22] lg:px-5">−{row.outQty}</td>
                        <td className="p-4 text-right text-[13px] font-semibold tabular-nums text-[#182230] lg:px-5">{row.closingQty}</td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#5a6675] lg:px-5">{formatIDR(row.inValue)}</td>
                        <td className="p-4 text-right text-[13px] tabular-nums text-[#5a6675] lg:px-5">{formatIDR(row.outValue)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
