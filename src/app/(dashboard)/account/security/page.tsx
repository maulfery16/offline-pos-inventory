'use client';
import { useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/core/auth/client';
import { useAuthPayload } from '@/core/auth/useAuthPayload';
import { Input } from '@/shared/components/ui/input';

export default function AccountSecurityPage() {
  const auth = useAuthPayload();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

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
