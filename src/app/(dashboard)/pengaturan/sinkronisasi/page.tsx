'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/core/auth/client';
import { useAuthPayload } from '@/core/auth/useAuthPayload';
import { formatIDR } from '@/shared/utils';

interface SyncFailureRow {
  id: string;
  transactionId: string | null;
  error: string;
  createdAt: string;
  paymentMethod: string;
  itemCount: number;
  totalAmount: number;
  itemNames: string[];
  payload?: unknown;
}

interface PriceAnomalyRow {
  id: string;
  receiptNumber: string;
  transactionDate: string;
  totalAmount: number;
  discountAmount: number;
  manualDiscountAmount?: number;
  roundingAmount?: number;
  paymentMethod: string;
}

export default function SinkronisasiPage() {
  const auth = useAuthPayload();
  const [rows, setRows] = useState<SyncFailureRow[]>([]);
  const [priceAnomalies, setPriceAnomalies] = useState<PriceAnomalyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [replaying, setReplaying] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [resolvingAnomaly, setResolvingAnomaly] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/sync/failures');
      if (!res.ok) throw new Error('Gagal memuat data');
      const json = (await res.json()) as {
        data: SyncFailureRow[];
        priceAnomalies?: PriceAnomalyRow[];
      };
      setRows(json.data ?? []);
      setPriceAnomalies(json.priceAnomalies ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memuat data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleReplay(id: string) {
    setReplaying(id);
    try {
      const res = await apiFetch(`/api/sync/failures/${id}/replay`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Replay gagal');
      toast.success('Transaksi berhasil diproses ulang');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Replay gagal');
    } finally {
      setReplaying(null);
    }
  }

  async function handleSavePayload(id: string) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(editText);
    } catch {
      toast.error('Payload bukan JSON yang valid');
      return;
    }
    setSavingEdit(true);
    try {
      const res = await apiFetch(`/api/sync/failures/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payload: parsed }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Gagal menyimpan payload');
      toast.success('Payload diperbaiki. Klik Proses ulang untuk menerapkan.');
      setEditingId(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan payload');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleResolveAnomaly(id: string) {
    setResolvingAnomaly(id);
    try {
      const res = await apiFetch(`/api/sync/price-anomalies/${id}/resolve`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: 'Ditinjau admin' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Gagal menandai anomali');
      toast.success('Anomali harga ditandai selesai ditinjau.');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menandai anomali');
    } finally {
      setResolvingAnomaly(null);
    }
  }

  if (!auth) return null;

  return (
    <div className="grid gap-6">
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-[#e2e6ec] px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[#182230]">Transaksi gagal sinkron</h2>
            <p className="mt-0.5 text-[12px] text-[#5a6675]">
              Penjualan offline yang gagal diproses server dan menunggu diperbaiki atau diulang.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#e2e6ec] px-3 py-2 text-[13px] font-medium text-[#5a6675] hover:bg-[#f7f9fb] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Muat ulang
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16 text-[13px] text-[#5a6675]">
            Memuat…
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-[13px] text-[#5a6675]">
            <CheckCircle2 className="h-5 w-5 text-[#136b3f]" />
            <span>Tidak ada transaksi yang gagal sinkron.</span>
          </div>
        ) : (
          <ul className="divide-y divide-[#e2e6ec] list-none m-0 p-0">
            {rows.map((row) => (
              <li key={row.id} className="px-5 py-4 grid gap-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="m-0 text-[13px] font-semibold text-[#182230]">
                      {formatIDR(row.totalAmount)} · {row.itemCount} item · {row.paymentMethod}
                    </p>
                    <p className="m-0 mt-0.5 text-[12px] text-[#5a6675]">
                      {new Date(row.createdAt).toLocaleString('id-ID')}
                      {row.transactionId ? ` · ${row.transactionId}` : ''}
                    </p>
                    <p className="m-0 mt-0.5 text-[12px] text-[#5a6675]">
                      {row.itemNames.join(', ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (editingId === row.id) { setEditingId(null); return; }
                        setEditingId(row.id);
                        setEditText(JSON.stringify(row.payload ?? { transaction: {}, items: [] }, null, 2));
                      }}
                      className="rounded-[8px] border border-[#cbd2dc] px-3 py-2 text-[12px] font-medium text-[#5a6675] hover:border-[#0f6d5f] cursor-pointer"
                    >
                      {editingId === row.id ? 'Batal ubah' : 'Ubah payload'}
                    </button>
                    <button
                      type="button"
                      disabled={replaying === row.id}
                      onClick={() => void handleReplay(row.id)}
                      className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#0f6d5f] px-3 py-2 text-[12px] font-medium text-white hover:bg-[#0a5a4e] disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {replaying === row.id ? 'Memproses…' : 'Proses ulang'}
                    </button>
                  </div>
                </div>
                {editingId === row.id && (
                  <div className="grid gap-2">
                    <textarea
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      aria-label="Payload transaksi gagal"
                      className="min-h-[160px] w-full rounded-[8px] border border-[#cbd2dc] p-2 font-mono text-[11px] focus:outline-none focus:border-[#0f6d5f]"
                    />
                    <button
                      type="button"
                      disabled={savingEdit}
                      onClick={() => void handleSavePayload(row.id)}
                      className="justify-self-start rounded-[8px] bg-[#0f6d5f] px-3 py-2 text-[12px] font-medium text-white hover:bg-[#0a5a4e] disabled:opacity-50 cursor-pointer"
                    >
                      {savingEdit ? 'Menyimpan…' : 'Simpan payload'}
                    </button>
                  </div>
                )}
                <p className="m-0 flex items-start gap-1.5 rounded-[8px] bg-[#fbe8e5] px-3 py-2 text-[12px] text-[#a52b22]">
                  <AlertTriangle className="h-3.5 w-3.5 flex-none mt-0.5" />
                  <span>{row.error}</span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-[14px] border border-[#e2e6ec] bg-white overflow-hidden">
        <div className="border-b border-[#e2e6ec] px-5 py-4">
          <h2 className="text-[15px] font-semibold text-[#182230]">Transaksi dengan harga tidak sesuai master</h2>
          <p className="mt-0.5 text-[12px] text-[#5a6675]">
            Transaksi tetap tercatat, tetapi harga atau diskon dari perangkat berbeda dari aturan harga server.
          </p>
        </div>
        {priceAnomalies.length === 0 ? (
          <div className="px-5 py-6 text-[13px] text-[#5a6675]">Tidak ada anomali harga.</div>
        ) : (
          <ul className="divide-y divide-[#e2e6ec] list-none m-0 p-0">
            {priceAnomalies.map((tx) => (
              <li key={tx.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
                <div>
                  <p className="m-0 font-semibold text-[#182230]">{tx.receiptNumber}</p>
                  <p className="m-0 text-[12px] text-[#5a6675]">
                    {new Date(tx.transactionDate).toLocaleString('id-ID')} · {tx.paymentMethod}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-right tabular-nums">
                  <div>
                    <p className="m-0 font-semibold">{formatIDR(tx.totalAmount)}</p>
                    {tx.discountAmount > 0 && (
                      <p className="m-0 text-[12px] text-[#5a6675]">Diskon {formatIDR(tx.discountAmount)}</p>
                    )}
                    {Number(tx.manualDiscountAmount ?? 0) > 0 && (
                      <p className="m-0 text-[12px] text-[#5a6675]">Manual {formatIDR(Number(tx.manualDiscountAmount))}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={resolvingAnomaly === tx.id}
                    onClick={() => void handleResolveAnomaly(tx.id)}
                    className="rounded-[8px] border border-[#cbd2dc] px-3 py-1.5 text-[12px] font-medium text-[#5a6675] hover:border-[#0f6d5f] disabled:opacity-50 cursor-pointer"
                  >
                    {resolvingAnomaly === tx.id ? 'Menyimpan…' : 'Tandai ditinjau'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
