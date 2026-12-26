'use client';
import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/core/auth/client';
import { useAuthPayload } from '@/core/auth/useAuthPayload';
import { Input } from '@/shared/components/ui/input';

export default function PinOtorisasiPage() {
  const auth = useAuthPayload();
  const [pin, setPin] = useState('');
  const [saving, setSaving] = useState(false);

  async function savePin() {
    if (!auth?.userId) return;
    if (!/^\d{4,6}$/.test(pin)) {
      toast.error('PIN harus berupa angka 4–6 digit');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch(`/api/users/${auth.userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Gagal menyimpan PIN');
      }
      toast.success('PIN otorisasi admin berhasil disimpan');
      setPin('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan PIN');
    } finally {
      setSaving(false);
    }
  }

  if (!auth?.userId) return null;

  const roleLabel = auth.role === 'owner' ? 'Owner' : 'Admin';

  return (
    <div className="grid gap-6">
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white">
        <div className="border-b border-[#e2e6ec] px-6 py-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0f6d5f]" aria-hidden="true" />
            <div>
              <h2 className="m-0 text-[15px] font-semibold text-[#182230]">
                PIN Otorisasi Admin/Owner
              </h2>
              <p className="m-0 mt-0.5 text-[12px] text-[#5a6675]">
                PIN 4–6 digit milik akun {auth.userName ?? roleLabel} ({roleLabel}) untuk
                menyetujui hapus item dan diskon manual di kasir.
              </p>
            </div>
          </div>
        </div>
        <div className="grid gap-4 px-6 py-5">
          <div className="grid max-w-[280px] gap-1.5">
            <label htmlFor="admin-approval-pin" className="text-[12px] font-medium text-[#5a6675]">
              PIN baru (4–6 digit)
            </label>
            <Input
              id="admin-approval-pin"
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Masukkan PIN baru"
              disabled={saving}
              autoComplete="new-password"
              fullWidth
            />
          </div>
          <p className="m-0 max-w-[520px] text-[12px] leading-relaxed text-[#5a6675]">
            Setelah PIN diskon manual diverifikasi di kasir, otorisasi berlaku 12 jam untuk
            perangkat tersebut. PIN tersimpan pada akun Anda dan ikut diverifikasi saat kasir
            meminta otorisasi admin/owner.
          </p>
          <div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void savePin()}
              className="rounded-[8px] bg-[#0f6d5f] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#0a5a4e] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Menyimpan…' : 'Simpan PIN'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
