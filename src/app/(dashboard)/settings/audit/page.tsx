'use client';

import { useCallback, useEffect, useState, startTransition } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/core/auth/client';
import { useAuthPayload } from '@/core/auth/useAuthPayload';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';

interface AuditRow {
  id: string;
  userName: string | null;
  role: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: unknown;
  ip: string | null;
  createdAt: string;
}

export default function AuditLogPage() {
  const auth = useAuthPayload();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
      });
      if (actionFilter.trim()) qs.set('action', actionFilter.trim());
      const res = await apiFetch(`/api/audit-logs?${qs.toString()}`);
      if (!res.ok) throw new Error('Gagal memuat audit log');
      const json = (await res.json()) as {
        data: AuditRow[];
        pagination?: { total: number; totalPages: number };
      };
      setRows(json.data ?? []);
      setPagination({
        total: json.pagination?.total ?? json.data?.length ?? 0,
        totalPages: json.pagination?.totalPages ?? 1,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memuat audit log');
    } finally {
      setLoading(false);
    }
  }, [actionFilter, page, pageSize]);

  useEffect(() => {
    startTransition(() => {
      void load();
    });
  }, [load]);

  if (!auth) return null;

  return (
    <div className="grid gap-6">
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e6ec] px-5 py-4">
          <div>
            <h2 className="m-0 text-[15px] font-semibold text-[#182230]">Audit log</h2>
            <p className="m-0 mt-0.5 text-[12px] text-[#5a6675]">
              Jejak aksi sensitif: login, user/PIN, perangkat, ubah harga, void, dan koreksi stok.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="search"
              value={actionFilter}
              onChange={(e) => { setActionFilter(e.target.value); setPage(1); }}
              placeholder="Filter aksi, mis. user.reset_pin"
              aria-label="Filter aksi audit"
              className="min-h-[38px] w-[220px] px-3 text-[13px] border border-[#cbd2dc] rounded-[8px] focus:outline-none focus:border-[#0f6d5f]"
            />
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#e2e6ec] px-3 py-2 text-[13px] font-medium text-[#5a6675] hover:bg-[#f7f9fb] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Muat ulang
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16 text-[13px] text-[#5a6675]">
            Memuat…
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-[13px] text-[#5a6675]">
            <ShieldCheck className="h-5 w-5 text-[#136b3f]" />
            <span>Belum ada audit log.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[13px]">
              <thead>
                <tr className="border-b border-[#e2e6ec] bg-[#f8fafc] text-left text-[11px] uppercase tracking-wide text-[#5a6675]">
                  <th className="px-5 py-3 font-medium">Waktu</th>
                  <th className="px-3 py-3 font-medium">Pelaku</th>
                  <th className="px-3 py-3 font-medium">Aksi</th>
                  <th className="px-3 py-3 font-medium">Entitas</th>
                  <th className="px-3 py-3 font-medium">Detail</th>
                  <th className="px-5 py-3 font-medium">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e6ec]">
                {rows.map((row) => (
                  <tr key={row.id} className="align-top hover:bg-[#f8fafc]">
                    <td className="px-5 py-3 whitespace-nowrap tabular-nums text-[#5a6675]">
                      {new Date(row.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="px-3 py-3">
                      <span className="block font-medium text-[#182230]">{row.userName ?? '—'}</span>
                      <span className="text-[11px] text-[#8a94a3]">{row.role ?? '—'}</span>
                    </td>
                    <td className="px-3 py-3 font-mono text-[12px] text-[#0f6d5f]">{row.action}</td>
                    <td className="px-3 py-3 text-[#5a6675]">
                      {row.entityType ?? '—'}
                      {row.entityId ? <span className="block font-mono text-[11px]">{row.entityId}</span> : null}
                    </td>
                    <td className="max-w-[260px] break-words px-3 py-3 font-mono text-[11px] text-[#5a6675]">
                      {row.metadata ? JSON.stringify(row.metadata) : '—'}
                    </td>
                    <td className="px-5 py-3 font-mono text-[11px] text-[#5a6675]">{row.ip ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && pagination.total > 0 && (
          <TablePagination
            page={page}
            pageSize={pageSize}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        )}
      </div>
    </div>
  );
}
