'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Store, Wifi, WifiOff, Eye, EyeOff, Check, AlertCircle, CloudOff, Tablet } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/components/ui/select';
import { getDeviceToken, setDeviceToken, clearDeviceToken, getDeviceAuthHeaders, clearSessionToken, setSessionInfo, setTenantInfo, getTenantInfo, decodeSessionToken } from '@/core/auth/client';
import {
  loadOfflineBranches,
  loadOfflineCashiers,
  saveOfflineBranches,
  saveOfflineCredential,
  findOfflinePinCredential,
  findOfflinePasswordCredential,
  verifyOfflineSecret,
} from '@/core/auth/offlineCache';
import { resetLocalDeviceState } from '@/core/db/reset';
import { usePendingSyncCount } from '@/core/sync/usePendingSyncCount';
import { deviceRegistrationSchema, kasirLoginSchema, adminLoginSchema, type DeviceRegistrationForm, type AdminLoginForm } from '@/core/auth/schemas';
import { FieldError } from '@/shared/components/forms/FieldError';
import { fieldBorder } from '@/shared/components/forms/fieldBorder';

type Role = 'kasir' | 'admin' | 'owner';

// kasirOptions loaded from API in useEffect


// Debug-only: the offline simulator toggle is only rendered in dev builds.
const isDev = process.env.NODE_ENV === 'development';

export default function MasukPage() {
  const router = useRouter();
  const pendingSyncCount = usePendingSyncCount();
  const [selectedRole, setSelectedRole] = useState<Role>('kasir');
  const [pin, setPin] = useState('');
  const [selectedKasir, setSelectedKasir] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [selectedCabang, setSelectedCabang] = useState('semua');
  const [rememberDevice, setRememberDevice] = useState(true);
  const [isOffline, setIsOffline] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [kasirList, setKasirList] = useState<{ value: string; label: string }[]>([]);
  const [deviceToken, setDeviceTokenState] = useState<string | null>(null);
  const [storedTenantInfo, setStoredTenantInfo] = useState<ReturnType<typeof getTenantInfo>>(null);
  // Re-read tenant info after hydration (localStorage unavailable during SSR)
  useEffect(() => { setStoredTenantInfo(getTenantInfo()); }, []);
  const [cabangOptions, setCabangOptions] = useState<{ value: string; label: string }[]>([]);
  const [cabangLoading, setCabangLoading] = useState(false);
  const [lastSyncDisplay, setLastSyncDisplay] = useState<string | null>(null);

  // Device registration state
  const [showRegister, setShowRegister] = useState(false);
  const [reRegisterReason, setReRegisterReason] = useState<string | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [regError, setRegError] = useState('');

  const {
    register: registerReg,
    handleSubmit: handleSubmitReg,
    setValue: setRegValue,
    formState: { errors: regErrors },
  } = useForm<DeviceRegistrationForm>({
    resolver: zodResolver(deviceRegistrationSchema),
  });

  const {
    register: registerKasir,
    handleSubmit: handleSubmitKasir,
    control: controlKasir,
    setError: setKasirError,
    formState: { errors: kasirErrors },
  } = useForm({ resolver: zodResolver(kasirLoginSchema) });

  const {
    register: registerAdmin,
    handleSubmit: handleSubmitAdmin,
    control: controlAdmin,
    setValue: setAdminValue,
    watch: watchAdmin,
    formState: { errors: adminErrors },
  } = useForm<AdminLoginForm>({
    resolver: zodResolver(adminLoginSchema),
    defaultValues: { rememberDevice: true, cabang: '' },
  });

  const pinRef = useRef('');
  useEffect(() => { pinRef.current = pin; }, [pin]);

  useEffect(() => {
    const raw = localStorage.getItem('lastSyncAt');
    if (raw) {
      const d = new Date(raw);
      setLastSyncDisplay('Online — tersinkron ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    }
  }, []);

  const loadKasirList = (token: string) => {
    fetch('/api/users?role=kasir', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => {
        if (r.status === 401) {
          clearDeviceToken();
          setReRegisterReason('Sesi perangkat telah berakhir. Daftarkan ulang perangkat ini.');
          setShowRegister(true);
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((data) => {
        if (!data) return;
        const list = data?.data ?? data?.users ?? [];
        if (list.length > 0) {
          setKasirList(list.map((u: { id: string; name: string; shift?: string }) => ({
            value: u.id,
            label: u.shift ? `${u.name} — ${u.shift}` : u.name,
          })));
        }
      })
      .catch(() => {
        const cached = loadOfflineCashiers();
        if (cached.length > 0) {
          setKasirList(cached.map((c) => ({ value: c.userId, label: c.userName })));
        }
      });
  };

  useEffect(() => {
    setIsOffline(!navigator.onLine);
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    const token = getDeviceToken();
    setDeviceTokenState(token);
    if (!token) {
      setShowRegister(true);
      return;
    }
    loadKasirList(token);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!deviceToken) return;
    setCabangLoading(true);
    fetch('/api/branches', { headers: getDeviceAuthHeaders() })
      .then((r) => {
        if (r.status === 401) {
          clearDeviceToken();
          setReRegisterReason('Sesi perangkat telah berakhir. Daftarkan ulang perangkat ini.');
          setShowRegister(true);
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((data) => {
        if (!data) return;
        const branches = (data?.data ?? data?.branches ?? []) as Array<{ id: string; name: string }>;
        if (branches.length > 0) {
          saveOfflineBranches(branches);
          setCabangOptions(branches.map((b) => ({ value: b.id, label: b.name })));
        }
      })
      .catch(() => {
        const cached = loadOfflineBranches();
        if (cached.length > 0) {
          setCabangOptions(cached.map((b) => ({ value: b.id, label: b.name })));
        }
      })
      .finally(() => setCabangLoading(false));
  }, [deviceToken]);

  const handleRegisterDevice = handleSubmitReg(async (data: DeviceRegistrationForm) => {
    if (isRegistering) return;
    setRegError('');
    setIsRegistering(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantCode: data.tenantCode.trim(),
          branchCode: data.branchCode.trim(),
          deviceName: data.deviceName.trim(),
          adminPassword: data.adminPassword,
        }),
      });
      if (!res.ok) {
        const resData = await res.json().catch(() => ({}));
        setRegError(resData.error || 'Registrasi gagal. Periksa kode dan kata sandi.');
        return;
      }
      const resData = await res.json();
      await resetLocalDeviceState();
      setDeviceToken(resData.token);
      setDeviceTokenState(resData.token);
      if (resData.tenantName || resData.branchName) {
        setTenantInfo({ tenantName: resData.tenantName ?? '', branchName: resData.branchName ?? '' });
      }
      setShowRegister(false);
      setReRegisterReason(null);
      loadKasirList(resData.token);
    } catch {
      setRegError('Koneksi gagal. Periksa jaringan internet.');
    } finally {
      setIsRegistering(false);
    }
  });

  const pinInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const persistSession = (data: {
    role: string;
    userName?: string;
    userId?: string;
    branchId?: string;
    tenantId?: string;
    deviceId?: string;
    expiresAt?: number;
  }) => {
    clearSessionToken();
    setSessionInfo({
      ...data,
      expiresAt: data.expiresAt ?? Date.now() + 8 * 60 * 60 * 1000,
    });
  };

  const onKasirSubmit = handleSubmitKasir(async (data) => {
    const currentPin = pinRef.current;
    if (currentPin.length < 4) {
      setKasirError('pin', { type: 'manual', message: 'PIN harus 4–6 digit angka.' });
      return;
    }
    if (!data.kasirId) {
      setKasirError('kasirId', { type: 'manual', message: 'Pilih kasir aktif terlebih dahulu.' });
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/pin-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getDeviceAuthHeaders() },
        body: JSON.stringify({ userId: data.kasirId, pin: currentPin }),
      });
      if (!res.ok) {
        const resData = await res.json().catch(() => ({}));
        setKasirError('pin', { type: 'manual', message: resData.error || 'PIN salah. Coba lagi.' });
        return;
      }
      const resData = await res.json();
      await saveOfflineCredential({
        key: `pin:${resData.userId}`,
        userId: resData.userId,
        userName: resData.userName,
        role: resData.role,
        tenantId: resData.tenantId,
        branchId: resData.branchId,
        deviceId: resData.deviceId,
        secret: currentPin,
      });
      persistSession(resData);
      router.push('/kasir');
    } catch {
      const cached = findOfflinePinCredential(data.kasirId);
      if (cached && (await verifyOfflineSecret(cached, currentPin))) {
        persistSession({
          role: cached.role,
          userName: cached.userName,
          userId: cached.userId,
          tenantId: cached.tenantId,
          branchId: cached.branchId,
          deviceId: cached.deviceId,
          expiresAt: Date.now() + 8 * 60 * 60 * 1000,
        });
        router.push('/kasir');
        return;
      }
      setKasirError('pin', {
        type: 'manual',
        message: cached
          ? 'PIN salah. Coba lagi.'
          : 'Offline dan belum ada login tersimpan untuk kasir ini di perangkat. Sambungkan internet sekali.',
      });
    } finally {
      setIsSubmitting(false);
    }
  });

  // On-screen keypad writes to the same `pin` state that the hidden PIN input
  // is bound to, so the input stays the single source of truth for the dots.
  const handlePinKey = useCallback((key: string) => {
    if (isSubmitting) return;
    if (key === 'clear') {
      setPin('');
    } else if (key === 'back') {
      setPin((prev) => prev.slice(0, -1));
    } else if (pin.length < 6) {
      setPin((prev) => prev + key);
    }
  }, [pin, isSubmitting]);

  // Physical keyboard / device number-pad entry. Captured on the kasir form
  // wrapper so a cashier can type the PIN without tapping the on-screen pad.
  // The hidden PIN input handles its own keys natively; native form controls
  // (the kasir <select>) keep their own keys.
  const handlePhysicalKey = (e: React.KeyboardEvent) => {
    if (isSubmitting) return;
    const target = e.target as HTMLElement;
    if (target === pinInputRef.current) return;
    const tag = target.tagName;
    if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;

    const k = e.key;
    if (k >= '0' && k <= '9') {
      e.preventDefault();
      setPin((prev) => (prev.length < 6 ? prev + k : prev));
    } else if (k === 'Backspace') {
      e.preventDefault();
      setPin((prev) => prev.slice(0, -1));
    } else if (k === 'Enter') {
      e.preventDefault();
      formRef.current?.requestSubmit();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError('');

    if (selectedRole === 'kasir') {
      if (!selectedKasir) { setError('Pilih kasir aktif terlebih dahulu.'); return; }
      if (pin.length < 4) { setError('PIN harus 4–6 digit angka.'); return; }
      setIsSubmitting(true);
      try {
        const res = await fetch('/api/auth/pin-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getDeviceAuthHeaders() },
          body: JSON.stringify({ userId: selectedKasir, pin }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data.error || 'PIN salah. Coba lagi.');
          return;
        }
        const data = await res.json();
        persistSession(data);
        router.push('/kasir');
      } catch {
        setError('Koneksi gagal. Periksa jaringan internet.');
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const onAdminSubmit = handleSubmitAdmin(async (data: AdminLoginForm) => {
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getDeviceAuthHeaders() },
        body: JSON.stringify({
          email: data.email,
          password: data.password,
          branchId: selectedRole === 'owner' ? data.cabang : undefined,
        }),
      });
      if (!res.ok) {
        const resData = await res.json().catch(() => ({}));
        setError(resData.error || 'Email atau kata sandi salah.');
        return;
      }
      const resData = await res.json();
      await saveOfflineCredential({
        key: `email:${data.email.toLowerCase().trim()}`,
        userId: resData.userId,
        userName: resData.userName,
        role: resData.role,
        tenantId: resData.tenantId,
        branchId: resData.branchId,
        deviceId: resData.deviceId,
        secret: data.password,
      });
      persistSession(resData);
      router.push(selectedRole === 'owner' ? '/laporan' : '/inventaris');
    } catch {
      const cached = findOfflinePasswordCredential(data.email);
      if (cached && (await verifyOfflineSecret(cached, data.password))) {
        const chosenBranch =
          selectedRole === 'owner' ? data.cabang : cached.branchId;
        persistSession({
          role: cached.role,
          userName: cached.userName,
          userId: cached.userId,
          tenantId: cached.tenantId,
          branchId: chosenBranch || cached.branchId,
          deviceId: cached.deviceId,
          expiresAt: Date.now() + 8 * 60 * 60 * 1000,
        });
        router.push(cached.role === 'owner' ? '/laporan' : '/inventaris');
        return;
      }
      setError(
        cached
          ? 'Email atau kata sandi salah.'
          : 'Offline dan belum ada login tersimpan di perangkat ini. Sambungkan internet sekali.',
      );
    } finally {
      setIsSubmitting(false);
    }
  });

  const toggleOffline = () => setIsOffline((prev) => !prev);

  const handleRoleChange = (role: Role) => {
    setSelectedRole(role);
    if (role === 'admin') {
      setAdminValue('cabang', deviceBranchId || '');
    } else if (role === 'owner') {
      setAdminValue('cabang', cabangOptions[0]?.value ?? '');
    }
  };

  // Filter cabang by role: admin never sees the konsolidasi option.
  const adminCabang = watchAdmin('cabang');
  const deviceBranchId = (() => {
    if (!deviceToken) return '';
    const payload = decodeSessionToken<{ branchId?: string }>(deviceToken);
    return payload?.branchId ?? '';
  })();
  const visibleCabangOptions =
    selectedRole === 'admin'
      ? cabangOptions.filter((o) => o.value === deviceBranchId)
      : cabangOptions;

  useEffect(() => {
    if (!adminCabang && visibleCabangOptions.length > 0) {
      setAdminValue('cabang', visibleCabangOptions[0].value);
    }
  }, [adminCabang, visibleCabangOptions, setAdminValue]);

  return (
    <div className="min-h-screen flex items-start sm:items-center justify-center bg-[#f2f4f7] text-[#182230] p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-[30rem] bg-white border border-[#e2e6ec] rounded-[14px] shadow-[0_1px_2px_rgba(16,24,40,.05),0_18px_40px_-28px_rgba(16,24,40,.35)] p-6 lg:p-8 flex flex-col gap-6">
          {/* Connectivity banner — DESIGN.md Status Bar (Connectivity Banner) */}
          <div
            role="status"
            aria-live="polite"
            className={`-mx-6 -mt-6 lg:-mx-8 lg:-mt-8 flex items-center gap-3 px-6 lg:px-8 py-3 border-b rounded-t-[14px] ${
              isOffline ? 'bg-[#fdf0da] border-[#eccf9c] text-[#8a5300]' : 'bg-[#f7f8fa] border-[#e2e6ec] text-[#5a6675]'
            }`}
          >
            <span className="flex-none">
              {isOffline ? <WifiOff className="w-4 h-4" /> : <Wifi className="w-4 h-4" />}
            </span>
            <span className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-medium tabular-nums">
                {isOffline
                  ? `Offline — ${pendingSyncCount} transaksi menunggu sinkron`
                  : (lastSyncDisplay ?? 'Online — tersinkron')}
              </span>
              {isOffline && (
                <span className="text-xs">
                  {kasirList.length > 0
                    ? 'Kamu bisa masuk dengan PIN yang pernah dipakai di perangkat ini.'
                    : 'Sambungkan internet sekali untuk menyimpan login offline di perangkat ini.'}
                </span>
              )}
            </span>
          </div>

          {/* Logo — identity preserved inside the single login card (brand panel removed). */}
          <div className="flex items-center gap-3 font-bold text-lg tracking-tight text-[#182230]">
            <span className="grid place-items-center w-[38px] h-[38px] rounded-[10px] bg-[#0f6d5f] text-white">
              <Store className="w-[22px] h-[22px]" />
            </span>
            <span>{storedTenantInfo?.tenantName ?? 'Kasir POS'}</span>
          </div>

          {/* Device registration gate — shown when no device token is stored */}
          {showRegister ? (
            <>
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <Tablet className="w-5 h-5 text-[#0f6d5f]" />
                  <h1 className="m-0 text-xl font-bold tracking-tight leading-[1.3]">Daftarkan perangkat ini</h1>
                </div>
                <p className="m-0 text-sm text-[#5a6675]">Perangkat baru perlu didaftarkan sekali oleh admin toko sebelum bisa digunakan.</p>
              </div>

              {reRegisterReason && (
                <div role="alert" className="flex items-start gap-2 rounded-[8px] border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{reRegisterReason}</span>
                </div>
              )}

              <form onSubmit={handleRegisterDevice} className="grid gap-4">
                <div className="grid gap-2">
                  <label htmlFor="tenantCode" className="text-sm font-medium">Kode Toko</label>
                  <input
                    id="tenantCode"
                    type="text"
                    {...registerReg('tenantCode')}
                    onChange={(e) => setRegValue('tenantCode', e.target.value.toUpperCase(), { shouldValidate: true })}
                    placeholder="mis. TLC"
                    autoCapitalize="characters"
                    className={`w-full min-h-[46px] px-3 text-base border ${fieldBorder(!!regErrors.tenantCode, 'border-[#cbd2dc]')} rounded-[10px] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]`}
                  />
                  <FieldError>{regErrors.tenantCode?.message}</FieldError>
                  <p className="text-xs text-[#5a6675]">Tersedia di Pengaturan → Profil Toko.</p>
                </div>
                <div className="grid gap-2">
                  <label htmlFor="branchCode" className="text-sm font-medium">Kode Cabang</label>
                  <input
                    id="branchCode"
                    type="text"
                    {...registerReg('branchCode')}
                    onChange={(e) => setRegValue('branchCode', e.target.value.toUpperCase(), { shouldValidate: true })}
                    placeholder="mis. PUSAT"
                    autoCapitalize="characters"
                    className={`w-full min-h-[46px] px-3 text-base border ${fieldBorder(!!regErrors.branchCode, 'border-[#cbd2dc]')} rounded-[10px] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]`}
                  />
                  <FieldError>{regErrors.branchCode?.message}</FieldError>
                  <p className="text-xs text-[#5a6675]">Tersedia di Pengaturan → Cabang.</p>
                </div>
                <div className="grid gap-2">
                  <label htmlFor="deviceName" className="text-sm font-medium">Nama Perangkat</label>
                  <input
                    id="deviceName"
                    type="text"
                    {...registerReg('deviceName')}
                    placeholder="mis. iPad Kasir 1"
                    className={`w-full min-h-[46px] px-3 text-base border ${fieldBorder(!!regErrors.deviceName, 'border-[#cbd2dc]')} rounded-[10px] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]`}
                  />
                  <FieldError>{regErrors.deviceName?.message}</FieldError>
                </div>
                <div className="grid gap-2">
                  <label htmlFor="adminPassword" className="text-sm font-medium">Kata Sandi Admin</label>
                  <input
                    id="adminPassword"
                    type="password"
                    {...registerReg('adminPassword')}
                    placeholder="Kata sandi admin toko"
                    className={`w-full min-h-[46px] px-3 text-base border ${fieldBorder(!!regErrors.adminPassword, 'border-[#cbd2dc]')} rounded-[10px] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]`}
                  />
                  <FieldError>{regErrors.adminPassword?.message}</FieldError>
                </div>

                {regError && (
                  <div role="alert" className="flex gap-2 p-3 rounded-[6px] bg-[#fbe8e5] text-[#a52b22] text-sm">
                    <AlertCircle className="flex-none w-4 h-4 mt-0.5" aria-hidden="true" />
                    <span>{regError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isRegistering}
                  className="min-h-[48px] w-full flex items-center justify-center gap-2 px-4 text-base font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] cursor-pointer transition-all hover:bg-[#0b564a] active:translate-y-0.5 focus:outline-none focus-visible:outline-2 focus-visible:outline-[#0f6d5f] focus-visible:outline-offset-2 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isRegistering ? 'Mendaftarkan…' : 'Daftarkan Perangkat'}
                </button>
              </form>
            </>
          ) : (
            <>
          {/* Heading — eyebrow removed per craft-floor kicker ban; heading carries its own weight. */}

          {/* Heading — eyebrow removed per craft-floor kicker ban; heading carries its own weight. */}
          <div className="flex flex-col gap-2">
            <h1 className="m-0 text-xl font-bold tracking-tight leading-[1.3]">Pilih peran kamu</h1>
            <p className="m-0 text-sm text-[#5a6675]">Setiap peran membuka modul yang berbeda. Kamu bisa berganti peran kapan saja sebelum masuk.</p>
          </div>

          {/* Role Selection */}
          <div className="grid gap-3" role="group" aria-label="Pilih peran pengguna">
            {[
              { role: 'kasir' as Role, icon: <ShoppingBagIcon />, name: 'Kasir', desc: 'Transaksi cepat di modul kasir. Masuk dengan PIN.' },
              { role: 'admin' as Role, icon: <GraduationCapIcon />, name: 'Admin / Manajer Toko', desc: 'Barang masuk, stok opname, dan pengelolaan batch FEFO.' },
              { role: 'owner' as Role, icon: <BarChartIcon />, name: 'Owner / Pemilik Usaha', desc: 'Laporan laba, margin kotor, dan analitik semua cabang.' },
            ].map(({ role, icon, name, desc }) => (
              <button
                key={role}
                type="button"
                onClick={() => handleRoleChange(role)}
                className={`w-full text-left cursor-pointer grid grid-cols-[40px_1fr_20px] gap-3 items-center p-3 rounded-[10px] border transition-all focus:outline-none focus-visible:outline-2 focus-visible:outline-[#0f6d5f] focus-visible:outline-offset-2 ${
                  selectedRole === role
                    ? 'border-[#0f6d5f] bg-[#e2f2ee]'
                    : 'border-[#cbd2dc] bg-white hover:border-[#0f6d5f]'
                }`}
                aria-pressed={selectedRole === role}
              >
                <span className={`w-10 h-10 grid place-items-center rounded-[6px] transition-colors ${
                  selectedRole === role ? 'bg-[#0f6d5f] text-white' : 'bg-[#f7f8fa] text-[#5a6675]'
                }`}>
                  {icon}
                </span>
                <span>
                  <span className="text-base font-semibold">{name}</span>
                  <p className="m-0 mt-0.5 text-xs text-[#5a6675] leading-snug">{desc}</p>
                </span>
                <span className={`transition-opacity ${selectedRole === role ? 'opacity-100 text-[#0f6d5f]' : 'opacity-0'}`}>
                  <Check className="w-[18px] h-[18px]" />
                </span>
              </button>
            ))}
          </div>

          {/* Forms */}
          <form ref={formRef} onSubmit={selectedRole === 'kasir' ? onKasirSubmit : onAdminSubmit} className="grid gap-5">
            {/* Kasir Form */}
            {selectedRole === 'kasir' && (
              <div className="grid gap-5" onKeyDown={handlePhysicalKey}>
                <div className="grid gap-2">
                  <label htmlFor="kasir" className="text-sm font-medium">Kasir aktif</label>
                  <div className="relative">
                    <Controller
                      name="kasirId"
                      control={controlKasir}
                      render={({ field }) => (
                        <Select
                          value={field.value ?? selectedKasir}
                          onValueChange={(v) => {
                            setSelectedKasir(v);
                            field.onChange(v);
                          }}
                        >
                          <SelectTrigger
                            id="kasir"
                            className={`w-full min-h-[46px] text-base ${fieldBorder(!!kasirErrors.kasirId, 'border-[#cbd2dc]')}`}
                          >
                            <SelectValue placeholder="— Pilih kasir —" />
                          </SelectTrigger>
                          <SelectContent>
                            {kasirList.length > 0
                              ? kasirList.map((opt) => (
                                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                                ))
                              : <SelectItem value="__none__" disabled>— Tidak ada kasir terdaftar —</SelectItem>
                            }
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <FieldError>{kasirErrors.kasirId?.message as string | undefined}</FieldError>
                </div>

                <div className="grid gap-2">
                  <label htmlFor="pin" className="text-sm font-medium">PIN 4–6 digit</label>
                  <div
                    className="flex items-center justify-between gap-3 p-3 border border-[#e2e6ec] rounded-[10px] bg-[#f7f8fa] cursor-text transition-colors focus-within:border-[#0f6d5f] focus-within:ring-[3px] focus-within:ring-[#e2f2ee]"
                    onClick={() => pinInputRef.current?.focus()}
                    aria-live="polite"
                    aria-atomic="true"
                    aria-label={`${pin.length} digit PIN dimasukkan`}
                  >
                    <input
                      ref={pinInputRef}
                      id="pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="sr-only outline-none"
                      aria-label="Masukkan PIN"
                    />
                    <div className="flex gap-2">
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <span
                          key={i}
                          className={`w-3.5 h-3.5 rounded-full border-2 transition-colors ${
                            i < pin.length ? 'bg-[#182230] border-[#182230]' : 'border-[#cbd2dc] bg-transparent'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-xs text-[#5a6675] tabular-nums whitespace-nowrap">{pin.length} digit</span>
                  </div>
                  <p className="text-xs text-[#5a6675]">Tekan angka di keypad atau gunakan papan angka perangkat.</p>
                  <p className="text-xs text-[#5a6675]">Belum punya PIN? Admin toko dapat membuatkan.</p>
                  <FieldError>{kasirErrors.pin?.message as string | undefined}</FieldError>
                </div>

                {/* Keypad */}
                <div className="grid grid-cols-3 gap-3">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'].map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handlePinKey(key)}
                      aria-label={key === 'clear' ? 'Hapus semua digit' : key === 'back' ? 'Hapus satu digit' : undefined}
                      className={`min-h-[52px] grid place-items-center rounded-[10px] border text-base font-medium transition-all cursor-pointer ${
                        key === 'clear' || key === 'back'
                          ? 'text-[#5a6675] bg-[#f7f8fa] border-[#cbd2dc]'
                          : 'text-[#182230] bg-white border-[#cbd2dc] hover:border-[#0f6d5f] hover:bg-[#e2f2ee]'
                      } active:scale-[0.97] focus:outline-none focus-visible:outline-2 focus-visible:outline-[#0f6d5f] focus-visible:outline-offset-2`}
                    >
                      {key === 'clear' ? <ClearIcon /> : key === 'back' ? <BackspaceIcon /> : key}
                    </button>
                  ))}
                </div>

                {/* Enter / OK — submit in flow without leaving the keypad */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="min-h-[52px] w-full flex items-center justify-center gap-2 px-4 text-base font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] cursor-pointer transition-all hover:bg-[#0b564a] active:translate-y-0.5 focus:outline-none focus-visible:outline-2 focus-visible:outline-[#0f6d5f] focus-visible:outline-offset-2 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSubmitting ? 'Memproses…' : 'Masuk'}
                </button>
              </div>
            )}

            {/* Admin/Owner Form */}
            {selectedRole !== 'kasir' && (
              <div className="grid gap-5">
                <div className="grid gap-2">
                  <label htmlFor="email" className="text-sm font-medium">Email kerja</label>
                  <input
                    id="email"
                    type="email"
                    {...registerAdmin('email')}
                    placeholder="nama@tokolintascabang.id"
                    className={`w-full min-h-[46px] px-3 text-base border ${fieldBorder(!!adminErrors.email, 'border-[#cbd2dc]')} rounded-[10px] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]`}
                  />
                  <FieldError>{adminErrors.email?.message}</FieldError>
                </div>

                <div className="grid gap-2">
                  <label htmlFor="password" className="text-sm font-medium">Kata sandi</label>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      {...registerAdmin('password')}
                      className={`w-full min-h-[46px] px-3 pr-24 text-base border ${fieldBorder(!!adminErrors.password, 'border-[#cbd2dc]')} rounded-[10px] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[44px] px-3 text-sm font-medium text-[#5a6675] bg-transparent border-none rounded-[6px] cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-[#0f6d5f] focus-visible:outline-offset-2"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <FieldError>{adminErrors.password?.message}</FieldError>
                </div>

                <div className="grid gap-2">
                  <label htmlFor="cabang" className="text-sm font-medium">
                    Cabang{cabangLoading && <span className="ml-1 text-[#5a6675] font-normal">— memuat…</span>}
                  </label>
                  <div className="relative">
                    <Controller
                      name="cabang"
                      control={controlAdmin}
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger
                            id="cabang"
                            className={`w-full min-h-[46px] text-base ${fieldBorder(!!adminErrors.cabang, 'border-[#cbd2dc]')}`}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {visibleCabangOptions.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <FieldError>{adminErrors.cabang?.message}</FieldError>
                  <p className="text-xs text-[#5a6675]">Admin terkunci ke cabang perangkat ini; owner dapat memilih cabang tujuan laporan.</p>
                </div>

                <div className="grid gap-1">
                  <label className="inline-flex items-center gap-2 text-sm text-[#5a6675] cursor-pointer">
                    <input
                      type="checkbox"
                      {...registerAdmin('rememberDevice')}
                      className="w-[18px] h-[18px] accent-[#182230]"
                    />
                    <span>Ingat perangkat ini selama 30 hari</span>
                  </label>
                  {watchAdmin('rememberDevice') && storedTenantInfo && (
                    <p className="m-0 text-xs text-[#5a6675]">Perangkat terdaftar di cabang {storedTenantInfo.branchName}.</p>
                  )}
                </div>
              </div>
            )}

            {/* Error */}
            {error && (
              <div role="alert" className="flex gap-2 p-3 rounded-[6px] bg-[#fbe8e5] text-[#a52b22] text-sm">
                <AlertCircle className="flex-none w-4 h-4 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {/* Submit — primary CTA for admin/owner. The kasir flow submits in-flow via the keypad
                "Masuk" key, so it does not render a second teal CTA here (One Teal Rule: one CTA per view). */}
            {selectedRole !== 'kasir' && (
              <button
                type="submit"
                disabled={isSubmitting}
                className="min-h-[48px] w-full flex items-center justify-center gap-2 px-4 text-base font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] cursor-pointer transition-all hover:bg-[#0b564a] active:translate-y-0.5 focus:outline-none focus-visible:outline-2 focus-visible:outline-[#0f6d5f] focus-visible:outline-offset-2 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isSubmitting ? 'Memproses…' : 'Masuk ke dasbor'}
              </button>
            )}

            <p className="flex flex-wrap items-center justify-between gap-2 pt-5 border-t border-[#e2e6ec] text-xs text-[#5a6675]">
              <button type="button" className="text-sm font-medium text-[#5a6675] bg-transparent border-none cursor-pointer hover:underline">
                {selectedRole === 'kasir' ? 'Lupa PIN?' : 'Lupa kata sandi?'}
              </button>
              <span>
                {selectedRole === 'kasir'
                  ? 'Hubungi admin toko untuk reset PIN.'
                  : selectedRole === 'admin'
                  ? 'Hubungi owner atau admin lain untuk reset kata sandi.'
                  : 'Hubungi dukungan teknis untuk reset kata sandi.'}
              </span>
            </p>
          </form>
            </> /* end login form fragment */
          )} {/* end showRegister conditional */}

          {/* Meta */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-5 border-t border-[#e2e6ec] text-xs text-[#5a6675]">
            <span className="inline-flex items-center gap-2">
              <CloudOff className="flex-none w-4 h-4" aria-hidden="true" />
              <span>Halaman ini bisa dibuka walau internet putus.</span>
            </span>
            {isDev && (
              <button
                type="button"
                onClick={toggleOffline}
                className="text-sm font-medium text-[#5a6675] bg-transparent border-none cursor-pointer hover:underline"
              >
                {isOffline ? 'Kembali online' : 'Simulasikan offline'}
              </button>
            )}
          </div>

          {/* Branch + version — ambient info relocated from the removed brand panel. */}
          {storedTenantInfo && (
            <p className="m-0 text-center text-xs text-[#5a6675]">
              {storedTenantInfo.branchName}
            </p>
          )}
        </div>
    </div>
  );
}

// Icon components
function ShoppingBagIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 4h6l1.2 4H7.8L9 4Z" />
      <path d="M4.5 8h15l-1.3 10.4A2 2 0 0 1 16.2 20H7.8a2 2 0 0 1-2-1.6L4.5 8Z" />
      <path d="M9.5 12.5h5" />
    </svg>
  );
}

function GraduationCapIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 7.5V17a2 2 0 0 1-1.6 1.9l-6 1.2-6-1.2A2 2 0 0 1 4.8 17V7.5" />
      <path d="m3 8 9-4 9 4-9 3.6L3 8Z" />
      <path d="M12 11.6V20" />
    </svg>
  );
}

function BarChartIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19h16" />
      <path d="M6.5 19V9.5" />
      <path d="M12 19V5" />
      <path d="M17.5 19v-6" />
    </svg>
  );
}

function BackspaceIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6H9l-5 6 5 6h11a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1Z" />
      <path d="m15 10-3 4m0-4 3 4" />
    </svg>
  );
}

function ClearIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="m15 9-6 6m0-6 6 6" />
    </svg>
  );
}
