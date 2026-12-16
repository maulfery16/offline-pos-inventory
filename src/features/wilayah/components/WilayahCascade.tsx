'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select';
import { FieldError } from '@/shared/components/forms/FieldError';
import type {
  KabupatenItem,
  KecamatanItem,
  KelurahanItem,
  ProvinsiItem,
  WilayahResponse,
  WilayahValue,
} from '../types';

type LoadState = 'idle' | 'loading' | 'error' | 'empty';

type WilayahErrors = Partial<Record<keyof WilayahValue, string>>;

interface WilayahCascadeProps {
  value: WilayahValue;
  onChange: (_val: WilayahValue) => void;
  disabled?: boolean;
}

const EMPTY_VALUE: WilayahValue = {
  provinsiId: null,
  kabupatenId: null,
  kecamatanId: null,
  kelurahanId: null,
};

const MAX_ERROR_LENGTH = 100;

function truncateError(message: string): string {
  return message.length > MAX_ERROR_LENGTH
    ? `${message.slice(0, MAX_ERROR_LENGTH - 1)}…`
    : message;
}

async function fetchLevel<T>(url: string): Promise<T[]> {
  const res = await fetch(url);
  const body: WilayahResponse<T> = await res.json().catch(() => ({ error: 'Gagal memuat data' }));
  if (!res.ok || 'error' in body) {
    const message =
      !res.ok && 'error' in body && body.error ? body.error : 'Gagal memuat data wilayah';
    throw new Error(message);
  }
  return body.data;
}

/**
 * WilayahCascade — empat combobox bertingkat Provinsi → Kabupaten →
 * Kecamatan → Kelurahan berbasis kode BPS.
 *
 * Controlled component, kompatibel dengan React Hook Form via Controller:
 * <Controller name="wilayah" control={control}
 *   render={({ field }) => (
 *     <WilayahCascade value={field.value ?? EMPTY} onChange={field.onChange} />
 *   )}
 * />
 */
export function WilayahCascade({ value, onChange, disabled = false }: WilayahCascadeProps) {
  const v = value ?? EMPTY_VALUE;

  // --- Options per level -------------------------------------------------
  const [provinsiOptions, setProvinsiOptions] = useState<ProvinsiItem[]>([]);
  const [kabupatenOptions, setKabupatenOptions] = useState<KabupatenItem[]>([]);
  const [kecamatanOptions, setKecamatanOptions] = useState<KecamatanItem[]>([]);
  const [kelurahanOptions, setKelurahanOptions] = useState<KelurahanItem[]>([]);

  // --- Load state per level ----------------------------------------------
  const [provinsiLoad, setProvinsiLoad] = useState<LoadState>('idle');
  const [kabupatenLoad, setKabupatenLoad] = useState<LoadState>('idle');
  const [kecamatanLoad, setKecamatanLoad] = useState<LoadState>('idle');
  const [kelurahanLoad, setKelurahanLoad] = useState<LoadState>('idle');

  // --- Parent id the current options were loaded for (external hydration) -
  const [kabupatenLoadedFor, setKabupatenLoadedFor] = useState<string | null>(null);
  const [kecamatanLoadedFor, setKecamatanLoadedFor] = useState<string | null>(null);
  const [kelurahanLoadedFor, setKelurahanLoadedFor] = useState<string | null>(null);

  const [errors, setErrors] = useState<WilayahErrors>({});

  // --- Loaders -----------------------------------------------------------
  const loadKabupaten = useCallback(async (provinsiId: string) => {
    setKabupatenLoad('loading');
    setErrors(prev => ({ ...prev, kabupatenId: undefined }));
    try {
      const data = await fetchLevel<KabupatenItem>(
        `/api/wilayah/provinsi/${provinsiId}/kabupaten`
      );
      setKabupatenOptions(data);
      setKabupatenLoad(data.length > 0 ? 'idle' : 'empty');
    } catch (err) {
      setKabupatenOptions([]);
      setKabupatenLoad('error');
      setErrors(prev => ({
        ...prev,
        kabupatenId: truncateError(err instanceof Error ? err.message : 'Gagal memuat data'),
      }));
    }
  }, []);

  const loadKecamatan = useCallback(async (kabupatenId: string) => {
    setKecamatanLoad('loading');
    setErrors(prev => ({ ...prev, kecamatanId: undefined }));
    try {
      const data = await fetchLevel<KecamatanItem>(
        `/api/wilayah/kabupaten/${kabupatenId}/kecamatan`
      );
      setKecamatanOptions(data);
      setKecamatanLoad(data.length > 0 ? 'idle' : 'empty');
    } catch (err) {
      setKecamatanOptions([]);
      setKecamatanLoad('error');
      setErrors(prev => ({
        ...prev,
        kecamatanId: truncateError(err instanceof Error ? err.message : 'Gagal memuat data'),
      }));
    }
  }, []);

  const loadKelurahan = useCallback(async (kecamatanId: string) => {
    setKelurahanLoad('loading');
    setErrors(prev => ({ ...prev, kelurahanId: undefined }));
    try {
      const data = await fetchLevel<KelurahanItem>(
        `/api/wilayah/kecamatan/${kecamatanId}/kelurahan`
      );
      setKelurahanOptions(data);
      setKelurahanLoad(data.length > 0 ? 'idle' : 'empty');
    } catch (err) {
      setKelurahanOptions([]);
      setKelurahanLoad('error');
      setErrors(prev => ({
        ...prev,
        kelurahanId: truncateError(err instanceof Error ? err.message : 'Gagal memuat data'),
      }));
    }
  }, []);

  // 8.2 — mount fetch provinsi
  useEffect(() => {
    let cancelled = false;
    setProvinsiLoad('loading');
    (async () => {
      try {
        const data = await fetchLevel<ProvinsiItem>('/api/wilayah/provinsi');
        if (cancelled) return;
        setProvinsiOptions(data);
        setProvinsiLoad(data.length > 0 ? 'idle' : 'empty');
      } catch (err) {
        if (cancelled) return;
        setProvinsiLoad('error');
        setErrors(prev => ({
          ...prev,
          provinsiId: truncateError(err instanceof Error ? err.message : 'Gagal memuat data'),
        }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 8.6 — external value changes (RHF reset / edit forms): load children
  // when parent value present but options were never (or no longer) loaded
  // for that parent.
  useEffect(() => {
    if (v.provinsiId && kabupatenLoadedFor !== v.provinsiId && kabupatenLoad !== 'loading') {
      setKabupatenLoadedFor(v.provinsiId);
      loadKabupaten(v.provinsiId);
    }
  }, [v.provinsiId, kabupatenLoadedFor, kabupatenLoad, loadKabupaten]);

  useEffect(() => {
    if (v.kabupatenId && kecamatanLoadedFor !== v.kabupatenId && kecamatanLoad !== 'loading') {
      setKecamatanLoadedFor(v.kabupatenId);
      loadKecamatan(v.kabupatenId);
    }
  }, [v.kabupatenId, kecamatanLoadedFor, kecamatanLoad, loadKecamatan]);

  useEffect(() => {
    if (v.kecamatanId && kelurahanLoadedFor !== v.kecamatanId && kelurahanLoad !== 'loading') {
      setKelurahanLoadedFor(v.kecamatanId);
      loadKelurahan(v.kecamatanId);
    }
  }, [v.kecamatanId, kelurahanLoadedFor, kelurahanLoad, loadKelurahan]);

  // --- Change handlers ---------------------------------------------------
  function handleProvinsiChange(provinsiId: string) {
    onChange({
      provinsiId,
      kabupatenId: null,
      kecamatanId: null,
      kelurahanId: null,
    });
    setKabupatenOptions([]);
    setKecamatanOptions([]);
    setKelurahanOptions([]);
    setKecamatanLoad('idle');
    setKelurahanLoad('idle');
    setKecamatanLoadedFor(null);
    setKelurahanLoadedFor(null);
    setErrors(prev => ({
      ...prev,
      kabupatenId: undefined,
      kecamatanId: undefined,
      kelurahanId: undefined,
    }));
    setKabupatenLoadedFor(provinsiId);
    loadKabupaten(provinsiId);
  }

  function handleKabupatenChange(kabupatenId: string) {
    onChange({
      provinsiId: v.provinsiId,
      kabupatenId,
      kecamatanId: null,
      kelurahanId: null,
    });
    setKecamatanOptions([]);
    setKelurahanOptions([]);
    setKelurahanLoad('idle');
    setKelurahanLoadedFor(null);
    setErrors(prev => ({
      ...prev,
      kecamatanId: undefined,
      kelurahanId: undefined,
    }));
    setKecamatanLoadedFor(kabupatenId);
    loadKecamatan(kabupatenId);
  }

  function handleKecamatanChange(kecamatanId: string) {
    onChange({
      provinsiId: v.provinsiId,
      kabupatenId: v.kabupatenId,
      kecamatanId,
      kelurahanId: null,
    });
    setKelurahanOptions([]);
    setKelurahanLoadedFor(kecamatanId);
    loadKelurahan(kecamatanId);
  }

  // --- Derived state -----------------------------------------------------
  const provinsiReady = Boolean(v.provinsiId);
  const kabupatenReady = provinsiReady && Boolean(v.kabupatenId);
  const kecamatanReady = kabupatenReady && Boolean(v.kecamatanId);

  const provinsiDisabled =
    disabled || provinsiLoad === 'loading' || provinsiLoad === 'empty';
  const kabupatenDisabled =
    disabled || !provinsiReady || kabupatenLoad === 'loading' || kabupatenLoad === 'empty';
  const kecamatanDisabled =
    disabled || !kabupatenReady || kecamatanLoad === 'loading' || kecamatanLoad === 'empty';
  const kelurahanDisabled =
    disabled || !kecamatanReady || kelurahanLoad === 'loading' || kelurahanLoad === 'empty';

  return (
    <div className="flex flex-col gap-4">
      {/* Provinsi */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="wilayah-provinsi" className="text-sm font-medium text-[#182230]">
          Provinsi
        </label>
        <Select
          value={v.provinsiId ?? undefined}
          onValueChange={handleProvinsiChange}
          disabled={provinsiDisabled}
          name="provinsiId"
        >
          <SelectTrigger id="wilayah-provinsi" aria-label="Provinsi">
            <SelectValue
              placeholder={
                provinsiLoad === 'loading'
                  ? 'Memuat…'
                  : provinsiLoad === 'empty'
                    ? 'Tidak ada data'
                    : 'Pilih provinsi'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {provinsiOptions.map(item => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {provinsiLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">
            Memuat provinsi…
          </p>
        )}
        {errors.provinsiId && <FieldError>{errors.provinsiId}</FieldError>}
      </div>

      {/* Kabupaten */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="wilayah-kabupaten" className="text-sm font-medium text-[#182230]">
          Kabupaten / Kota
        </label>
        <Select
          value={v.kabupatenId ?? undefined}
          onValueChange={handleKabupatenChange}
          disabled={kabupatenDisabled}
          name="kabupatenId"
        >
          <SelectTrigger id="wilayah-kabupaten" aria-label="Kabupaten">
            <SelectValue
              placeholder={
                !provinsiReady
                  ? 'Pilih provinsi dulu'
                  : kabupatenLoad === 'loading'
                    ? 'Memuat…'
                    : kabupatenLoad === 'empty'
                      ? 'Tidak ada data'
                      : 'Pilih kabupaten'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {kabupatenOptions.map(item => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {kabupatenLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">
            Memuat kabupaten…
          </p>
        )}
        {errors.kabupatenId && <FieldError>{errors.kabupatenId}</FieldError>}
      </div>

      {/* Kecamatan */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="wilayah-kecamatan" className="text-sm font-medium text-[#182230]">
          Kecamatan
        </label>
        <Select
          value={v.kecamatanId ?? undefined}
          onValueChange={handleKecamatanChange}
          disabled={kecamatanDisabled}
          name="kecamatanId"
        >
          <SelectTrigger id="wilayah-kecamatan" aria-label="Kecamatan">
            <SelectValue
              placeholder={
                !kabupatenReady
                  ? 'Pilih kabupaten dulu'
                  : kecamatanLoad === 'loading'
                    ? 'Memuat…'
                    : kecamatanLoad === 'empty'
                      ? 'Tidak ada data'
                      : 'Pilih kecamatan'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {kecamatanOptions.map(item => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {kecamatanLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">
            Memuat kecamatan…
          </p>
        )}
        {errors.kecamatanId && <FieldError>{errors.kecamatanId}</FieldError>}
      </div>

      {/* Kelurahan */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="wilayah-kelurahan" className="text-sm font-medium text-[#182230]">
          Kelurahan / Desa
        </label>
        <Select
          value={v.kelurahanId ?? undefined}
          onValueChange={kelurahanId =>
            onChange({
              provinsiId: v.provinsiId,
              kabupatenId: v.kabupatenId,
              kecamatanId: v.kecamatanId,
              kelurahanId,
            })
          }
          disabled={kelurahanDisabled}
          name="kelurahanId"
        >
          <SelectTrigger id="wilayah-kelurahan" aria-label="Kelurahan">
            <SelectValue
              placeholder={
                !kecamatanReady
                  ? 'Pilih kecamatan dulu'
                  : kelurahanLoad === 'loading'
                    ? 'Memuat…'
                    : kelurahanLoad === 'empty'
                      ? 'Tidak ada data'
                      : 'Pilih kelurahan'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {kelurahanOptions.map(item => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {kelurahanLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">
            Memuat kelurahan…
          </p>
        )}
        {errors.kelurahanId && <FieldError>{errors.kelurahanId}</FieldError>}
      </div>
    </div>
  );
}

export default WilayahCascade;
