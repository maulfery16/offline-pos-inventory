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
  RegencyItem,
  DistrictItem,
  VillageItem,
  ProvinceItem,
  RegionResponse,
  RegionValue,
} from '../types';

type LoadState = 'idle' | 'loading' | 'error' | 'empty';

type RegionErrors = Partial<Record<keyof RegionValue, string>>;

interface RegionCascadeProps {
  value: RegionValue;
  onChange: (_val: RegionValue) => void;
  disabled?: boolean;
}

const EMPTY_VALUE: RegionValue = {
  provinceId: null,
  regencyId: null,
  districtId: null,
  villageId: null,
};

const MAX_ERROR_LENGTH = 100;

function truncateError(message: string): string {
  return message.length > MAX_ERROR_LENGTH
    ? `${message.slice(0, MAX_ERROR_LENGTH - 1)}…`
    : message;
}

async function fetchLevel<T>(url: string): Promise<T[]> {
  const res = await fetch(url);
  const body: RegionResponse<T> = await res.json().catch(() => ({ error: 'Gagal memuat data' }));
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
export function RegionCascade({ value, onChange, disabled = false }: RegionCascadeProps) {
  const v = value ?? EMPTY_VALUE;

  // --- Options per level -------------------------------------------------
  const [provinceOptions, setProvinceOptions] = useState<ProvinceItem[]>([]);
  const [regencyOptions, setRegencyOptions] = useState<RegencyItem[]>([]);
  const [districtOptions, setDistrictOptions] = useState<DistrictItem[]>([]);
  const [villageOptions, setVillageOptions] = useState<VillageItem[]>([]);

  // --- Load state per level ----------------------------------------------
  const [provinceLoad, setProvinceLoad] = useState<LoadState>('idle');
  const [regencyLoad, setRegencyLoad] = useState<LoadState>('idle');
  const [districtLoad, setDistrictLoad] = useState<LoadState>('idle');
  const [villageLoad, setVillageLoad] = useState<LoadState>('idle');

  // --- Parent id the current options were loaded for (external hydration) -
  const [regencyLoadedFor, setRegencyLoadedFor] = useState<string | null>(null);
  const [districtLoadedFor, setDistrictLoadedFor] = useState<string | null>(null);
  const [villageLoadedFor, setVillageLoadedFor] = useState<string | null>(null);

  const [errors, setErrors] = useState<RegionErrors>({});

  // --- Loaders -----------------------------------------------------------
  const loadRegency = useCallback(async (provinceId: string) => {
    setRegencyLoad('loading');
    setErrors(prev => ({ ...prev, regencyId: undefined }));
    try {
      const data = await fetchLevel<RegencyItem>(
        `/api/regions/provinces/${provinceId}/regencies`
      );
      setRegencyOptions(data);
      setRegencyLoad(data.length > 0 ? 'idle' : 'empty');
    } catch (err) {
      setRegencyOptions([]);
      setRegencyLoad('error');
      setErrors(prev => ({
        ...prev,
        regencyId: truncateError(err instanceof Error ? err.message : 'Gagal memuat data'),
      }));
    }
  }, []);

  const loadDistrict = useCallback(async (regencyId: string) => {
    setDistrictLoad('loading');
    setErrors(prev => ({ ...prev, districtId: undefined }));
    try {
      const data = await fetchLevel<DistrictItem>(
        `/api/regions/regencies/${regencyId}/districts`
      );
      setDistrictOptions(data);
      setDistrictLoad(data.length > 0 ? 'idle' : 'empty');
    } catch (err) {
      setDistrictOptions([]);
      setDistrictLoad('error');
      setErrors(prev => ({
        ...prev,
        districtId: truncateError(err instanceof Error ? err.message : 'Gagal memuat data'),
      }));
    }
  }, []);

  const loadVillage = useCallback(async (districtId: string) => {
    setVillageLoad('loading');
    setErrors(prev => ({ ...prev, villageId: undefined }));
    try {
      const data = await fetchLevel<VillageItem>(
        `/api/regions/districts/${districtId}/villages`
      );
      setVillageOptions(data);
      setVillageLoad(data.length > 0 ? 'idle' : 'empty');
    } catch (err) {
      setVillageOptions([]);
      setVillageLoad('error');
      setErrors(prev => ({
        ...prev,
        villageId: truncateError(err instanceof Error ? err.message : 'Gagal memuat data'),
      }));
    }
  }, []);

  // 8.2 — mount fetch provinsi
  useEffect(() => {
    let cancelled = false;
    setProvinceLoad('loading');
    (async () => {
      try {
        const data = await fetchLevel<ProvinceItem>('/api/regions/provinces');
        if (cancelled) return;
        setProvinceOptions(data);
        setProvinceLoad(data.length > 0 ? 'idle' : 'empty');
      } catch (err) {
        if (cancelled) return;
        setProvinceLoad('error');
        setErrors(prev => ({
          ...prev,
          provinceId: truncateError(err instanceof Error ? err.message : 'Gagal memuat data'),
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
    if (v.provinceId && regencyLoadedFor !== v.provinceId && regencyLoad !== 'loading') {
      setRegencyLoadedFor(v.provinceId);
      loadRegency(v.provinceId);
    }
  }, [v.provinceId, regencyLoadedFor, regencyLoad, loadRegency]);

  useEffect(() => {
    if (v.regencyId && districtLoadedFor !== v.regencyId && districtLoad !== 'loading') {
      setDistrictLoadedFor(v.regencyId);
      loadDistrict(v.regencyId);
    }
  }, [v.regencyId, districtLoadedFor, districtLoad, loadDistrict]);

  useEffect(() => {
    if (v.districtId && villageLoadedFor !== v.districtId && villageLoad !== 'loading') {
      setVillageLoadedFor(v.districtId);
      loadVillage(v.districtId);
    }
  }, [v.districtId, villageLoadedFor, villageLoad, loadVillage]);

  // --- Change handlers ---------------------------------------------------
  function handleProvinceChange(provinceId: string) {
    onChange({
      provinceId,
      regencyId: null,
      districtId: null,
      villageId: null,
    });
    setRegencyOptions([]);
    setDistrictOptions([]);
    setVillageOptions([]);
    setDistrictLoad('idle');
    setVillageLoad('idle');
    setDistrictLoadedFor(null);
    setVillageLoadedFor(null);
    setErrors(prev => ({
      ...prev,
      regencyId: undefined,
      districtId: undefined,
      villageId: undefined,
    }));
    setRegencyLoadedFor(provinceId);
    loadRegency(provinceId);
  }

  function handleRegencyChange(regencyId: string) {
    onChange({
      provinceId: v.provinceId,
      regencyId,
      districtId: null,
      villageId: null,
    });
    setDistrictOptions([]);
    setVillageOptions([]);
    setVillageLoad('idle');
    setVillageLoadedFor(null);
    setErrors(prev => ({
      ...prev,
      districtId: undefined,
      villageId: undefined,
    }));
    setDistrictLoadedFor(regencyId);
    loadDistrict(regencyId);
  }

  function handleDistrictChange(districtId: string) {
    onChange({
      provinceId: v.provinceId,
      regencyId: v.regencyId,
      districtId,
      villageId: null,
    });
    setVillageOptions([]);
    setVillageLoadedFor(districtId);
    loadVillage(districtId);
  }

  // --- Derived state -----------------------------------------------------
  const provinceReady = Boolean(v.provinceId);
  const regencyReady = provinceReady && Boolean(v.regencyId);
  const districtReady = regencyReady && Boolean(v.districtId);

  const provinceDisabled =
    disabled || provinceLoad === 'loading' || provinceLoad === 'empty';
  const regencyDisabled =
    disabled || !provinceReady || regencyLoad === 'loading' || regencyLoad === 'empty';
  const districtDisabled =
    disabled || !regencyReady || districtLoad === 'loading' || districtLoad === 'empty';
  const villageDisabled =
    disabled || !districtReady || villageLoad === 'loading' || villageLoad === 'empty';

  return (
    <div className="flex flex-col gap-4">
      {/* Provinsi */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="region-province" className="text-sm font-medium text-[#182230]">
          Provinsi
        </label>
        <Select
          value={v.provinceId ?? undefined}
          onValueChange={handleProvinceChange}
          disabled={provinceDisabled}
          name="provinceId"
        >
          <SelectTrigger id="region-province" aria-label="Provinsi">
            <SelectValue
              placeholder={
                provinceLoad === 'loading'
                  ? 'Memuat…'
                  : provinceLoad === 'empty'
                    ? 'Tidak ada data'
                    : 'Pilih provinsi'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {provinceOptions.map(item => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {provinceLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">
            Memuat provinsi…
          </p>
        )}
        {errors.provinceId && <FieldError>{errors.provinceId}</FieldError>}
      </div>

      {/* Kabupaten */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="region-regency" className="text-sm font-medium text-[#182230]">
          Kabupaten / Kota
        </label>
        <Select
          value={v.regencyId ?? undefined}
          onValueChange={handleRegencyChange}
          disabled={regencyDisabled}
          name="regencyId"
        >
          <SelectTrigger id="region-regency" aria-label="Kabupaten">
            <SelectValue
              placeholder={
                !provinceReady
                  ? 'Pilih provinsi dulu'
                  : regencyLoad === 'loading'
                    ? 'Memuat…'
                    : regencyLoad === 'empty'
                      ? 'Tidak ada data'
                      : 'Pilih kabupaten'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {regencyOptions.map(item => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {regencyLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">
            Memuat kabupaten…
          </p>
        )}
        {errors.regencyId && <FieldError>{errors.regencyId}</FieldError>}
      </div>

      {/* Kecamatan */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="region-district" className="text-sm font-medium text-[#182230]">
          Kecamatan
        </label>
        <Select
          value={v.districtId ?? undefined}
          onValueChange={handleDistrictChange}
          disabled={districtDisabled}
          name="districtId"
        >
          <SelectTrigger id="region-district" aria-label="Kecamatan">
            <SelectValue
              placeholder={
                !regencyReady
                  ? 'Pilih kabupaten dulu'
                  : districtLoad === 'loading'
                    ? 'Memuat…'
                    : districtLoad === 'empty'
                      ? 'Tidak ada data'
                      : 'Pilih kecamatan'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {districtOptions.map(item => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {districtLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">
            Memuat kecamatan…
          </p>
        )}
        {errors.districtId && <FieldError>{errors.districtId}</FieldError>}
      </div>

      {/* Kelurahan */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="region-village" className="text-sm font-medium text-[#182230]">
          Kelurahan / Desa
        </label>
        <Select
          value={v.villageId ?? undefined}
          onValueChange={villageId =>
            onChange({
              provinceId: v.provinceId,
              regencyId: v.regencyId,
              districtId: v.districtId,
              villageId,
            })
          }
          disabled={villageDisabled}
          name="villageId"
        >
          <SelectTrigger id="region-village" aria-label="Kelurahan">
            <SelectValue
              placeholder={
                !districtReady
                  ? 'Pilih kecamatan dulu'
                  : villageLoad === 'loading'
                    ? 'Memuat…'
                    : villageLoad === 'empty'
                      ? 'Tidak ada data'
                      : 'Pilih kelurahan'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {villageOptions.map(item => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {villageLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">
            Memuat kelurahan…
          </p>
        )}
        {errors.villageId && <FieldError>{errors.villageId}</FieldError>}
      </div>
    </div>
  );
}

export default RegionCascade;
