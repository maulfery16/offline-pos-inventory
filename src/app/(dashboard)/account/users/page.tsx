'use client';
import React, { useCallback, useEffect, useState, startTransition } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@/shared/utils/zodResolver';
import { toast } from 'sonner';
import {
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LockKeyhole,
  PlusCircle,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { apiFetch, getTenantInfo } from '@/core/auth/client';
import { useAuthPayload } from '@/core/auth/useAuthPayload';
import { userAddSchema, type UserAddForm } from '@/core/auth/schemas';
import { FieldError } from '@/shared/components/forms/FieldError';
import { cn } from '@/shared/utils/cn';
import { Input } from '@/shared/components/ui/input';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';

type UserRoleTab = 'kasir' | 'admin';

interface UserRow {
  id: string;
  name: string;
  role: string;
  email: string | null;
  branchId: string | null;
  branchName: string | null;
  isActive: boolean;
  createdAt: string;
}

function roleLabel(role: string): string {
  return role === 'admin' ? 'Admin' : 'Kasir';
}

export default function UsersPage() {
  const auth = useAuthPayload();
  const isOwner = auth?.role === 'owner';
  const [role, setRole] = useState<UserRoleTab>('kasir');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [branchId, setBranchId] = useState('');

  useEffect(() => {
    if (!branchId && auth?.branchId) startTransition(() => setBranchId(auth.branchId));
  }, [auth?.branchId, branchId]);
  const [deactivating, setDeactivating] = useState<string | null>(null);
  const [activating, setActivating] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [resetPin, setResetPin] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [showResetPin, setShowResetPin] = useState(false);
  const [resetPasswordTarget, setResetPasswordTarget] = useState<UserRow | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetPasswordSubmitting, setResetPasswordSubmitting] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    reset,
    formState: { errors },
  } = useForm<UserAddForm>({
    resolver: zodResolver(userAddSchema),
    defaultValues: { name: '', pin: '', email: '', password: '' },
  });

  const fetchUsers = useCallback(
    async (pageToFetch = page) => {
      setLoading(true);
      try {
        const res = await apiFetch(
          `/api/users?role=${role}&page=${pageToFetch}&limit=${pageSize}`,
        );
        if (!res.ok) throw new Error(`Gagal memuat daftar ${role === 'admin' ? 'admin' : 'kasir'}`);
        const json = (await res.json()) as {
          data?: UserRow[];
          pagination?: { total: number; totalPages: number };
        };
        setUsers(json.data ?? []);
        setPagination({
          total: json.pagination?.total ?? json.data?.length ?? 0,
          totalPages: json.pagination?.totalPages ?? 1,
        });
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : `Gagal memuat daftar ${role === 'admin' ? 'admin' : 'kasir'}`,
        );
      } finally {
        setLoading(false);
      }
    },
    [role, page, pageSize],
  );

  useEffect(() => {
    startTransition(() => {
      void fetchUsers();
    });
  }, [fetchUsers]);

  const switchRole = (next: UserRoleTab) => {
    if (next === role) return;
    setRole(next);
    setPage(1);
    setShowForm(false);
    setConfirmId(null);
    reset();
  };

  const handleAdd = handleSubmit(async (data) => {
    if (isOwner && !branchId) {
      toast.error('Pilih cabang terlebih dahulu');
      return;
    }
    let email = '';
    let password = '';
    if (role === 'admin') {
      email = (data.email ?? '').trim().toLowerCase();
      password = data.password ?? '';
      let invalid = false;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setError('email', { message: 'Email tidak valid' });
        invalid = true;
      }
      if (password.length < 8) {
        setError('password', { message: 'Kata sandi minimal 8 karakter' });
        invalid = true;
      }
      if (invalid) return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: data.name.trim(),
          pin: data.pin,
          role,
          branchId: isOwner ? branchId : auth?.branchId,
          ...(role === 'admin' ? { email, password } : {}),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(
          (err as { error?: string }).error ??
            `Gagal menambah ${role === 'admin' ? 'admin' : 'kasir'}`,
        );
      }
      toast.success(
        `${roleLabel(role)} "${data.name.trim()}" berhasil ditambahkan`,
      );
      reset();
      setShowForm(false);
      if (page === 1) void fetchUsers(1);
      else setPage(1);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : `Gagal menambah ${role === 'admin' ? 'admin' : 'kasir'}`,
      );
    } finally {
      setSubmitting(false);
    }
  });

  async function handleDeactivate(user: UserRow) {
    setDeactivating(user.id);
    try {
      const res = await apiFetch(`/api/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: false }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(
          (err as { error?: string }).error ?? 'Gagal menonaktifkan pengguna',
        );
      }
      toast.success(`${roleLabel(user.role)} "${user.name}" telah dinonaktifkan`);
      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, isActive: false } : u)),
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Gagal menonaktifkan pengguna',
      );
    } finally {
      setDeactivating(null);
    }
  }

  async function handleActivate(user: UserRow) {
    setActivating(user.id);
    try {
      const res = await apiFetch(`/api/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: true }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(
          (err as { error?: string }).error ?? 'Gagal mengaktifkan pengguna',
        );
      }
      toast.success(`${roleLabel(user.role)} "${user.name}" telah diaktifkan`);
      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, isActive: true } : u)),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengaktifkan pengguna');
    } finally {
      setActivating(null);
    }
  }

  function handleResetPin(user: UserRow) {
    setResetTarget(user);
    setResetPin('');
    setShowResetPin(false);
  }

  async function submitResetPin() {
    if (!resetTarget) return;
    if (!/^\d{4,6}$/.test(resetPin)) {
      toast.error('PIN harus berupa angka 4–6 digit');
      return;
    }
    setResetSubmitting(true);
    try {
      const res = await apiFetch(`/api/users/${resetTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: resetPin }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Gagal reset PIN');
      }
      toast.success(`PIN "${resetTarget.name}" berhasil diubah`);
      setResetTarget(null);
      setResetPin('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal reset PIN');
    } finally {
      setResetSubmitting(false);
    }
  }

  function handleResetPassword(user: UserRow) {
    setResetPasswordTarget(user);
    setResetPassword('');
    setShowResetPassword(false);
  }

  async function submitResetPassword() {
    if (!resetPasswordTarget) return;
    if (resetPassword.length < 8) {
      toast.error('Kata sandi minimal 8 karakter');
      return;
    }
    setResetPasswordSubmitting(true);
    try {
      const res = await apiFetch(`/api/users/${resetPasswordTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: resetPassword }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Gagal reset kata sandi');
      }
      toast.success(`Kata sandi "${resetPasswordTarget.name}" berhasil diubah`);
      setResetPasswordTarget(null);
      setResetPassword('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal reset kata sandi');
    } finally {
      setResetPasswordSubmitting(false);
    }
  }

  function getInitials(name: string): string {
    const words = name.trim().split(/\s+/);
    if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase();
    return name.slice(0, 2).toUpperCase();
  }

  function handleCancel() {
    setShowForm(false);
    reset();
    setConfirmId(null);
  }

  if (!auth) return null;

  const entityName = role === 'admin' ? 'Admin' : 'Kasir';
  const showBranch = Boolean(isOwner);
  const colSpan = showBranch ? 6 : 5;

  return (
    <div className="grid gap-6">
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e2e6ec] px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[#182230]">Daftar Pengguna</h2>
            <p className="mt-0.5 text-[12px] text-[#5a6675]">
              {isOwner
                ? 'Kelola akun kasir dan admin di seluruh cabang.'
                : 'Kelola akun kasir untuk cabang ini.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isOwner && (
              <div
                role="group"
                aria-label="Filter role pengguna"
                className="flex gap-1 rounded-[10px] bg-[#f7f8fa] p-1"
              >
                {(['kasir', 'admin'] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={role === item}
                    onClick={() => switchRole(item)}
                    className={cn(
                      'min-h-[36px] rounded-[7px] px-3 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]',
                      role === item
                        ? 'bg-white font-semibold text-[#182230] shadow-sm'
                        : 'text-[#5a6675]',
                    )}
                  >
                    {roleLabel(item)}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setShowForm((v) => !v);
                reset();
                setConfirmId(null);
              }}
              className={cn(
                'shrink-0 inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2',
                showForm
                  ? 'bg-[#e2f2ee] text-[#0f6d5f]'
                  : 'bg-[#0f6d5f] text-white hover:bg-[#0a5a4e]',
              )}
            >
              {showForm ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  <span>Tutup</span>
                </>
              ) : (
                <>
                  <PlusCircle className="h-3.5 w-3.5" />
                  <span>Tambah {entityName}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Add form */}
        {showForm && (
          <form
            onSubmit={handleAdd}
            className="relative border-b border-[#e2e6ec] bg-[#f7f9fb] px-5 py-4"
          >
            <div
              className="absolute inset-y-0 left-0 w-[3px] rounded-l-[14px] bg-[#0f6d5f]"
              aria-hidden="true"
            />
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-[#8a94a3]">
              {entityName} Baru
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="user-name" className="text-[12px] font-medium text-[#5a6675]">
                  Nama lengkap <span className="text-[#a52b22]" aria-hidden="true">*</span>
                </label>
                <Input
                  id="user-name"
                  type="text"
                  placeholder={role === 'admin' ? 'Contoh: Siti Rahayu' : 'Contoh: Budi Santoso'}
                  {...register('name')}
                  disabled={submitting}
                  autoComplete="off"
                  fullWidth
                />
                <FieldError>{errors.name?.message}</FieldError>
              </div>
              {role === 'admin' && (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="user-email" className="text-[12px] font-medium text-[#5a6675]">
                      Email <span className="text-[#a52b22]" aria-hidden="true">*</span>
                    </label>
                    <Input
                      id="user-email"
                      type="email"
                      placeholder="nama@toko.id"
                      {...register('email')}
                      disabled={submitting}
                      autoComplete="off"
                      fullWidth
                    />
                    <FieldError>{errors.email?.message}</FieldError>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="user-password" className="text-[12px] font-medium text-[#5a6675]">
                      Kata sandi <span className="text-[#a52b22]" aria-hidden="true">*</span>
                    </label>
                    <Input
                      id="user-password"
                      type="password"
                      placeholder="Minimal 8 karakter"
                      {...register('password')}
                      disabled={submitting}
                      autoComplete="new-password"
                      fullWidth
                    />
                    <FieldError>{errors.password?.message}</FieldError>
                  </div>
                </>
              )}
              {isOwner && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="user-branch" className="text-[12px] font-medium text-[#5a6675]">
                    Cabang <span className="text-[#a52b22]" aria-hidden="true">*</span>
                  </label>
                  <AsyncSearchableSelect<{ id: string; name: string }>
                    id="user-branch"
                    endpoint="/api/branches"
                    value={branchId}
                    onValueChange={setBranchId}
                    selectedOption={
                      branchId && branchId === auth?.branchId
                        ? {
                            value: branchId,
                            label: getTenantInfo()?.branchName ?? 'Cabang ini',
                          }
                        : null
                    }
                    mapOption={(branch) => ({ value: branch.id, label: branch.name })}
                    placeholder="Pilih cabang"
                    searchPlaceholder="Cari cabang…"
                    emptyMessage="Cabang tidak ditemukan."
                    disabled={submitting}
                    ariaLabel="Cabang pengguna"
                    className="w-full min-h-[40px] rounded-[8px] text-[13px]"
                  />
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="user-pin" className="text-[12px] font-medium text-[#5a6675]">
                  PIN (4–6 digit) <span className="text-[#a52b22]" aria-hidden="true">*</span>
                </label>
                <Input
                  id="user-pin"
                  type="password"
                  inputMode="numeric"
                  placeholder="••••"
                  maxLength={6}
                  {...register('pin')}
                  onChange={(e) =>
                    setValue('pin', e.target.value.replace(/\D/g, ''), { shouldValidate: true })
                  }
                  disabled={submitting}
                  autoComplete="new-password"
                  fullWidth
                />
                <FieldError>{errors.pin?.message}</FieldError>
              </div>
            </div>
            {role === 'admin' && (
              <p className="mt-2 text-[11px] text-[#5a6675]">
                Admin masuk dengan email dan kata sandi.
              </p>
            )}
            <div className="mt-3 flex items-center gap-2">
              <button
                type="submit"
                disabled={submitting}
                className="rounded-[8px] bg-[#0f6d5f] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#0a5a4e] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? 'Menyimpan…' : 'Simpan'}
              </button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={submitting}
                className="rounded-[8px] px-4 py-2 text-[13px] font-medium text-[#5a6675] transition-colors hover:bg-[#f0f3f7]"
              >
                Batal
              </button>
            </div>
          </form>
        )}

        {/* Body */}
        {loading ? (
          <div className="divide-y divide-[#e2e6ec]">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex animate-pulse items-center gap-3 px-5 py-4">
                <div className="h-8 w-8 flex-none rounded-full bg-[#eaecf0]" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 rounded bg-[#eaecf0]" style={{ maxWidth: 160 }} />
                  <div className="h-2.5 rounded bg-[#eaecf0]" style={{ maxWidth: 80 }} />
                </div>
                <div className="h-5 w-14 rounded-full bg-[#eaecf0]" />
              </div>
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#f0f4f8]">
              <Users className="h-5 w-5 text-[#8a94a3]" />
            </div>
            <div>
              <p className="text-[14px] font-semibold text-[#182230]">
                Belum ada {role === 'admin' ? 'admin' : 'kasir'}
              </p>
              <p className="mx-auto mt-1 max-w-[280px] text-[12px] leading-relaxed text-[#8a94a3]">
                {role === 'admin'
                  ? 'Tambahkan akun admin agar manajer cabang bisa masuk dengan email dan kata sandi.'
                  : 'Tambahkan akun kasir agar staf bisa masuk ke modul POS.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowForm(true);
                setConfirmId(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#0f6d5f] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#0a5a4e] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Tambah {entityName} Pertama
            </button>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[720px]">
                <thead>
                  <tr className="border-b border-[#e2e6ec] bg-[#f7f9fb]">
                    <th scope="col" className="py-3 pl-5 pr-3 text-left text-[11px] font-semibold uppercase tracking-wide text-[#8a94a3]">
                      {entityName}
                    </th>
                    <th scope="col" className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-[#8a94a3]">
                      Email
                    </th>
                    {showBranch && (
                      <th scope="col" className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-[#8a94a3]">
                        Cabang
                      </th>
                    )}
                    <th scope="col" className="w-28 px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-[#8a94a3]">
                      Status
                    </th>
                    <th scope="col" className="w-36 px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-[#8a94a3]">
                      Terdaftar
                    </th>
                    <th scope="col" className="w-24 py-3 pl-3 pr-5 text-right text-[11px] font-semibold uppercase tracking-wide text-[#8a94a3]">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e2e6ec]">
                  {users.map((user) => (
                    <React.Fragment key={user.id}>
                      <tr
                        className={cn(
                          'transition-colors',
                          confirmId === user.id ? 'bg-[#fff8f7]' : 'hover:bg-[#f7f9fb]',
                        )}
                      >
                        <td className="py-3.5 pl-5 pr-3">
                          <div className="flex items-center gap-3">
                            <span
                              className="flex h-8 w-8 flex-none select-none items-center justify-center rounded-full bg-[#e2f2ee] text-[11px] font-bold text-[#0f6d5f]"
                              aria-hidden="true"
                            >
                              {getInitials(user.name)}
                            </span>
                            <span className="text-[13px] font-medium text-[#182230]">
                              {user.name}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-[13px] text-[#5a6675]">
                          {user.email ?? '—'}
                        </td>
                        {showBranch && (
                          <td className="px-3 py-3.5 text-[13px] text-[#5a6675]">
                            {user.branchName ?? '—'}
                          </td>
                        )}
                        <td className="px-3 py-3.5">
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                              user.isActive
                                ? 'bg-[#e3f4e9] text-[#136b3f]'
                                : 'bg-[#f0f2f5] text-[#8a94a3]',
                            )}
                          >
                            <span
                              className={cn(
                                'mr-1.5 h-1.5 w-1.5 rounded-full',
                                user.isActive ? 'bg-[#136b3f]' : 'bg-[#8a94a3]',
                              )}
                              aria-hidden="true"
                            />
                            {user.isActive ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-[12px] tabular-nums text-[#5a6675]">
                          {user.createdAt
                            ? new Date(user.createdAt).toLocaleDateString('id-ID', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              })
                            : '—'}
                        </td>
                        <td className="py-3.5 pl-3 pr-5">
                          <div className="flex items-center justify-end gap-1.5">
                            {user.isActive ? (
                              <>
                                {user.role === 'admin' ? (
                                  <button
                                    type="button"
                                    title="Reset kata sandi"
                                    aria-label={`Reset kata sandi ${user.name}`}
                                    onClick={() => handleResetPassword(user)}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#e2e6ec] text-[#5a6675] transition-colors hover:border-[#cbd2dc] hover:bg-[#f0f4f8] hover:text-[#182230] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
                                  >
                                    <LockKeyhole className="h-3.5 w-3.5" />
                                    <span className="sr-only">Reset kata sandi {user.name}</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    title="Reset PIN"
                                    aria-label={`Reset PIN ${user.name}`}
                                    onClick={() => handleResetPin(user)}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#e2e6ec] text-[#5a6675] transition-colors hover:border-[#cbd2dc] hover:bg-[#f0f4f8] hover:text-[#182230] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
                                  >
                                    <KeyRound className="h-3.5 w-3.5" />
                                    <span className="sr-only">Reset PIN {user.name}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title={confirmId === user.id ? 'Batal' : 'Nonaktifkan'}
                                  aria-label={
                                    confirmId === user.id
                                      ? `Batal nonaktifkan ${user.name}`
                                      : `Nonaktifkan ${user.name}`
                                  }
                                  disabled={deactivating === user.id}
                                  onClick={() =>
                                    setConfirmId((prev) => (prev === user.id ? null : user.id))
                                  }
                                  className={cn(
                                    'inline-flex h-8 w-8 items-center justify-center rounded-[8px] border transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2',
                                    confirmId === user.id
                                      ? 'border-[#e8b4ae] bg-[#fbe8e5] text-[#a52b22] focus-visible:ring-[#a52b22]'
                                      : 'border-[#e2e6ec] text-[#a52b22] hover:border-[#e8b4ae] hover:bg-[#fbe8e5] focus-visible:ring-[#a52b22]',
                                  )}
                                >
                                  {deactivating === user.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <UserX className="h-3.5 w-3.5" />
                                  )}
                                  <span className="sr-only">
                                    {confirmId === user.id ? 'Batal nonaktifkan' : 'Nonaktifkan'}{' '}
                                    {user.name}
                                  </span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                title="Aktifkan"
                                disabled={activating === user.id}
                                onClick={() => void handleActivate(user)}
                                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] border border-[#0f6d5f] px-2.5 text-[12px] font-medium text-[#0f6d5f] transition-colors hover:bg-[#e2f2ee] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
                              >
                                {activating === user.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <UserCheck className="h-3.5 w-3.5" />
                                )}
                                Aktifkan
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {confirmId === user.id && (
                        <tr className="border-b border-[#fdd9d3] bg-[#fff8f7]">
                          <td colSpan={colSpan} className="py-3 pl-5 pr-5">
                            <div className="flex flex-wrap items-center justify-between gap-4">
                              <p className="text-[13px] text-[#5a6675]">
                                Nonaktifkan{' '}
                                <span className="font-semibold text-[#182230]">{user.name}</span>?
                                Akun tidak bisa login setelah ini.
                              </p>
                              <div className="flex shrink-0 items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setConfirmId(null)}
                                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#e2e6ec] bg-white px-3 py-1.5 text-[12px] font-medium text-[#5a6675] transition-colors hover:bg-[#f7f9fb]"
                                >
                                  Batal
                                </button>
                                <button
                                  type="button"
                                  disabled={deactivating === user.id}
                                  onClick={() => {
                                    void handleDeactivate(user);
                                    setConfirmId(null);
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#a52b22] px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#8c2319] disabled:opacity-60"
                                >
                                  {deactivating === user.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <UserX className="h-3 w-3" />
                                  )}
                                  Ya, Nonaktifkan
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
              <div className="border-t border-[#e2e6ec] bg-[#f7f9fb] px-5 py-3">
                <p className="text-[12px] text-[#8a94a3]">
                  {users.filter((u) => u.isActive).length} aktif di halaman ini
                  {users.some((u) => !u.isActive) && (
                    <> · {users.filter((u) => !u.isActive).length} nonaktif</>
                  )}{' '}
                  · {pagination.total} total
                </p>
              </div>
            </div>

            {/* Mobile card list */}
            <ul className="m-0 list-none divide-y divide-[#e2e6ec] p-0 sm:hidden">
              {users.map((user) => (
                <li key={user.id} className="px-4 py-4">
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-9 w-9 flex-none select-none items-center justify-center rounded-full bg-[#e2f2ee] text-[11px] font-bold text-[#0f6d5f]"
                      aria-hidden="true"
                    >
                      {getInitials(user.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="m-0 truncate text-[14px] font-medium text-[#182230]">
                        {user.name}
                      </p>
                      <p className="m-0 mt-0.5 truncate text-[12px] text-[#5a6675]">
                        {user.email ?? '—'}
                        {isOwner && user.branchName ? ` · ${user.branchName}` : ''}
                      </p>
                      <div className="mt-1 flex items-center gap-2">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
                            user.isActive
                              ? 'bg-[#e3f4e9] text-[#136b3f]'
                              : 'bg-[#f0f2f5] text-[#8a94a3]',
                          )}
                        >
                          {user.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                        {user.createdAt && (
                          <span className="text-[11px] tabular-nums text-[#8a94a3]">
                            {new Date(user.createdAt).toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {user.isActive ? (
                    <div className="mt-3 flex items-center gap-2">
                      {user.role === 'admin' ? (
                        <button
                          type="button"
                          onClick={() => handleResetPassword(user)}
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-[#e2e6ec] bg-white px-3 py-2 text-[12px] font-medium text-[#5a6675] transition-colors hover:bg-[#f7f9fb] hover:text-[#182230]"
                        >
                          <LockKeyhole className="h-3.5 w-3.5" />
                          Reset Kata Sandi
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleResetPin(user)}
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-[#e2e6ec] bg-white px-3 py-2 text-[12px] font-medium text-[#5a6675] transition-colors hover:bg-[#f7f9fb] hover:text-[#182230]"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Reset PIN
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={deactivating === user.id}
                        onClick={() =>
                          setConfirmId((prev) => (prev === user.id ? null : user.id))
                        }
                        className={cn(
                          'inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[10px] border px-3 py-2 text-[12px] font-medium transition-colors disabled:opacity-50',
                          confirmId === user.id
                            ? 'border-[#e8b4ae] bg-[#fbe8e5] text-[#a52b22]'
                            : 'border-[#e2e6ec] bg-white text-[#a52b22] hover:border-[#e8b4ae] hover:bg-[#fbe8e5]',
                        )}
                      >
                        {deactivating === user.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <UserX className="h-3.5 w-3.5" />
                        )}
                        Nonaktifkan
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3">
                      <button
                        type="button"
                        disabled={activating === user.id}
                        onClick={() => void handleActivate(user)}
                        className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-[10px] border border-[#0f6d5f] bg-white px-3 py-2 text-[12px] font-medium text-[#0f6d5f] transition-colors hover:bg-[#e2f2ee] disabled:opacity-50"
                      >
                        {activating === user.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <UserCheck className="h-3.5 w-3.5" />
                        )}
                        Aktifkan
                      </button>
                    </div>
                  )}
                  {confirmId === user.id && user.isActive && (
                    <div className="mt-3 rounded-[10px] border border-[#fdd9d3] bg-[#fff8f7] px-4 py-3">
                      <p className="text-[12px] leading-relaxed text-[#5a6675]">
                        Akun ini tidak bisa login setelah dinonaktifkan. Lanjutkan?
                      </p>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmId(null)}
                          className="inline-flex min-h-[36px] flex-1 items-center justify-center rounded-[8px] border border-[#e2e6ec] bg-white px-3 py-2 text-[12px] font-medium text-[#5a6675] transition-colors hover:bg-[#f7f9fb]"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={deactivating === user.id}
                          onClick={() => {
                            void handleDeactivate(user);
                            setConfirmId(null);
                          }}
                          className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-[#a52b22] px-3 py-2 text-[12px] font-medium text-white transition-colors hover:bg-[#8c2319] disabled:opacity-60"
                        >
                          {deactivating === user.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : null}
                          Ya, Nonaktifkan
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <div className="border-t border-[#e2e6ec] bg-[#f7f9fb] px-4 py-3 sm:hidden">
              <p className="text-[12px] text-[#8a94a3]">
                {users.filter((u) => u.isActive).length} aktif · {pagination.total} total
              </p>
            </div>
          </>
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

      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          <div role="dialog" aria-modal="true" aria-label="Reset PIN kasir" className="w-[min(440px,92vw)] rounded-[14px] border border-[#e2e6ec] bg-white">
            <div className="grid gap-3 p-5">
              <h2 className="m-0 text-lg font-bold">Reset PIN · {resetTarget.name}</h2>
              <p className="m-0 text-xs text-[#5a6675]">Masukkan PIN baru 4–6 digit untuk kasir ini.</p>
              <div className="relative">
                <input
                  type={showResetPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={6}
                  value={resetPin}
                  onChange={(e) => setResetPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  aria-label="PIN baru"
                  className="min-h-[44px] w-full rounded-[10px] border border-[#cbd2dc] px-3 pr-12 text-center text-lg tabular-nums tracking-widest focus:border-[#0f6d5f] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPin((prev) => !prev)}
                  aria-label={showResetPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                  className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-[6px] text-[#5a6675] hover:text-[#182230] focus:outline-none focus-visible:outline-2 focus-visible:outline-[#0f6d5f]"
                >
                  {showResetPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
              <button type="button" onClick={() => setResetTarget(null)} className="min-h-[42px] cursor-pointer rounded-[10px] border border-[#cbd2dc] bg-white px-4 text-sm font-semibold hover:border-[#0f6d5f]">
                Batal
              </button>
              <button type="button" disabled={resetSubmitting} onClick={() => void submitResetPin()} className="min-h-[42px] cursor-pointer rounded-[10px] border border-[#0f6d5f] bg-[#0f6d5f] px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-55">
                {resetSubmitting ? 'Menyimpan…' : 'Simpan PIN'}
              </button>
            </div>
          </div>
        </div>
      )}

      {resetPasswordTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          <div role="dialog" aria-modal="true" aria-label="Reset kata sandi admin" className="w-[min(440px,92vw)] rounded-[14px] border border-[#e2e6ec] bg-white">
            <div className="grid gap-3 p-5">
              <h2 className="m-0 text-lg font-bold">Reset Kata Sandi · {resetPasswordTarget.name}</h2>
              <p className="m-0 text-xs text-[#5a6675]">
                Masukkan kata sandi baru minimal 8 karakter. Admin masuk dengan email dan kata sandi ini.
              </p>
              <div className="relative">
                <input
                  type={showResetPassword ? 'text' : 'password'}
                  id="reset-password-input"
                  autoComplete="new-password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  aria-label="Kata sandi baru"
                  className="min-h-[44px] w-full rounded-[10px] border border-[#cbd2dc] px-3 pr-12 text-sm focus:border-[#0f6d5f] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPassword((prev) => !prev)}
                  aria-label={showResetPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-[6px] text-[#5a6675] hover:text-[#182230] focus:outline-none focus-visible:outline-2 focus-visible:outline-[#0f6d5f]"
                >
                  {showResetPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#e2e6ec] bg-[#f7f8fa] p-4">
              <button type="button" onClick={() => setResetPasswordTarget(null)} className="min-h-[42px] cursor-pointer rounded-[10px] border border-[#cbd2dc] bg-white px-4 text-sm font-semibold hover:border-[#0f6d5f]">
                Batal
              </button>
              <button type="button" disabled={resetPasswordSubmitting} onClick={() => void submitResetPassword()} className="min-h-[42px] cursor-pointer rounded-[10px] border border-[#0f6d5f] bg-[#0f6d5f] px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-55">
                {resetPasswordSubmitting ? 'Menyimpan…' : 'Simpan Kata Sandi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
