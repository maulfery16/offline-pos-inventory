'use client';
import { useState } from 'react';
import { KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/core/auth/client';
import { useAuthPayload } from '@/core/auth/useAuthPayload';
import { Input } from '@/shared/components/ui/input';

export default function KeamananAkunPage() {
  const auth = useAuthPayload();
  const [pin, setPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  async function savePin() {
    if (!auth?.userId) return;
    if (!/^\d{4,6}$/.test(pin)) {
      toast.error('PIN harus berupa angka 4–6 digit');
      return;
    }
    setSavingPin(true);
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
      setSavingPin(false);
    }
  }

  async function changePassword() {
    if (!currentPassword || newPassword.length < 8) {
      toast.error('Kata sandi saat ini wajib diisi dan kata sandi baru minimal 8 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    setChangingPassword(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Gagal mengganti kata sandi');
      toast.success('Kata sandi berhasil diganti.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengganti kata sandi');
    } finally {
      setChangingPassword(false);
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
              disabled={savingPin}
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
              disabled={savingPin}
              onClick={() => void savePin()}
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#0f6d5f] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#0a5a4e] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              {savingPin ? 'Menyimpan…' : 'Simpan PIN'}
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-[14px] border border-[#e2e6ec] bg-white">
        <div className="border-b border-[#e2e6ec] px-6 py-4">
          <div className="flex items-start gap-3">
            <LockKeyhole className="mt-0.5 h-5 w-5 shrink-0 text-[#0f6d5f]" aria-hidden="true" />
            <div>
              <h2 className="m-0 text-[15px] font-semibold text-[#182230]">Ganti Kata Sandi</h2>
              <p className="m-0 mt-0.5 text-[12px] text-[#5a6675]">
                Untuk akun {auth.userName ?? roleLabel} ({roleLabel}). Minimal 8 karakter.
              </p>
            </div>
          </div>
        </div>
        <div className="grid gap-4 px-6 py-5 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <label htmlFor="current-password" className="text-xs font-medium text-[#5a6675]">
              Kata sandi saat ini
            </label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={changingPassword}
              fullWidth
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="new-password" className="text-xs font-medium text-[#5a6675]">
              Kata sandi baru
            </label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={changingPassword}
              fullWidth
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="confirm-password" className="text-xs font-medium text-[#5a6675]">
              Konfirmasi kata sandi baru
            </label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={changingPassword}
              fullWidth
            />
          </div>
          <div className="flex justify-end sm:col-span-3">
            <button
              type="button"
              disabled={changingPassword}
              onClick={() => void changePassword()}
              className="rounded-[8px] bg-[#0f6d5f] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#0a5a4e] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {changingPassword ? 'Menyimpan…' : 'Ganti Kata Sandi'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
