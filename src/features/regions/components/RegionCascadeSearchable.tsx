/** Feature: master-pelanggan, Task 7.1 */
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
} from '@/features/regions/types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type LoadState = 'idle' | 'loading' | 'error' | 'empty';
type RegionErrors = Partial<Record<keyof RegionValue, string>>;

interface RegionCascadeSearchableProps {
  value: RegionValue;
  onChange: (_val: RegionValue) => void;
  disabled?: boolean;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const EMPTY_VALUE: RegionValue = {
  provinceId: null,
  regencyId: null,
  districtId: null,
  villageId: null,
};

const MAX_ERROR_LENGTH = 100;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

function filterByQuery<T extends { name: string }>(items: T[], query: string): T[] {
  if (!query) return items;
  const q = query.toLowerCase();
  return items.filter(item => item.name.toLowerCase().includes(q));
}

// ---------------------------------------------------------------------------
// SearchInput — a small search box rendered inside each SelectContent
// ---------------------------------------------------------------------------

interface SearchInputProps {
  value: string;
  onChange: (_v: string) => void;
  placeholder?: string;
}

function SearchInput({ value, onChange, placeholder = 'Cari…' }: SearchInputProps) {
  const ref = useRef<HTMLInputElement>(null);

  // Prevent the Select from capturing keystrokes while typing in this input.
  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    e.stopPropagation();
  }

  // Auto-focus when the dropdown opens (the Input is rendered after open).
  useEffect(() => {
    // Small timeout lets Radix finish its mount animation before focusing.
    const id = setTimeout(() => ref.current?.focus(), 50);
    return () => clearTimeout(id);
  }, []);

  return (
    <div className="px-2 pb-1 pt-2 sticky top-0 bg-white z-10">
      <input
        ref={ref}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="flex h-9 w-full rounded-md border border-[#cbd2dc] bg-white px-3 py-1 text-[13px] text-[#182230] placeholder:text-[#9aa3ad] focus:outline-none focus:border-[#0f6d5f] focus:ring-[2px] focus:ring-[#e2f2ee]"
        autoComplete="off"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

/**
 * WilayahCascadeSearchable — empat combobox bertingkat Provinsi → Kabupaten →
 * Kecamatan → Kelurahan dengan search/filter client-side per level.
 *
 * Compatible dengan React Hook Form via Controller:
 * ```tsx
 * <Controller name="wilayah" control={control}
 *   render={({ field }) => (
 *     <WilayahCascadeSearchable value={field.value ?? EMPTY} onChange={field.onChange} />
 *   )}
 * />
 * ```
 *
 * Behaviors:
 * - Filter 1+ chars, case-insensitive (Req 4.4)
 * - "Tidak ada hasil" when no match (Req 4.5)
 * - Cascade reset: changing upper level clears lowers (Req 4.2, 4.3)
 * - Edit-hydration: external value triggers loading child options (Req 4.6, 4.7)
 * - Fallback warning when stored code not found after loading (Req 4.11)
 */
export function RegionCascadeSearchable({
  value,
  onChange,
  disabled = false,
}: RegionCascadeSearchableProps) {
  const v = value ?? EMPTY_VALUE;

  // --- Options per level ---------------------------------------------------
  const [provinceOptions, setProvinceOptions] = useState<ProvinceItem[]>([]);
  const [regencyOptions, setRegencyOptions] = useState<RegencyItem[]>([]);
  const [districtOptions, setDistrictOptions] = useState<DistrictItem[]>([]);
  const [villageOptions, setVillageOptions] = useState<VillageItem[]>([]);

  // --- Load states ---------------------------------------------------------
  const [provinceLoad, setProvinceLoad] = useState<LoadState>('idle');
  const [regencyLoad, setRegencyLoad] = useState<LoadState>('idle');
  const [districtLoad, setDistrictLoad] = useState<LoadState>('idle');
  const [villageLoad, setVillageLoad] = useState<LoadState>('idle');

  // --- Parent ids tracked to avoid re-fetching same data ------------------
  const [regencyLoadedFor, setRegencyLoadedFor] = useState<string | null>(null);
  const [districtLoadedFor, setDistrictLoadedFor] = useState<string | null>(null);
  const [villageLoadedFor, setVillageLoadedFor] = useState<string | null>(null);

  // --- Errors --------------------------------------------------------------
  const [errors, setErrors] = useState<RegionErrors>({});

  // --- Search queries per level --------------------------------------------
  const [provinceSearch, setProvinceSearch] = useState('');
  const [regencySearch, setRegencySearch] = useState('');
  const [districtSearch, setDistrictSearch] = useState('');
  const [villageSearch, setVillageSearch] = useState('');

  // --- Filtered options (derived) ------------------------------------------
  const filteredProvince = filterByQuery(provinceOptions, provinceSearch);
  const filteredRegency = filterByQuery(regencyOptions, regencySearch);
  const filteredDistrict = filterByQuery(districtOptions, districtSearch);
  const filteredVillage = filterByQuery(villageOptions, villageSearch);

  // --- Not-found fallback tracking ----------------------------------------
  // After options load, if the stored id doesn't appear in options, show warning.
  const [provinceNotFound, setProvinceNotFound] = useState(false);
  const [regencyNotFound, setRegencyNotFound] = useState(false);
  const [districtNotFound, setDistrictNotFound] = useState(false);
  const [villageNotFound, setVillageNotFound] = useState(false);

  // --- Loaders -------------------------------------------------------------
  const loadRegency = useCallback(async (provinceId: string) => {
    setRegencyLoad('loading');
    setRegencySearch('');
    setRegencyNotFound(false);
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
    setDistrictSearch('');
    setDistrictNotFound(false);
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
    setVillageSearch('');
    setVillageNotFound(false);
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

  // --- Initial: load provinsi on mount -------------------------------------
  useEffect(() => {
    let cancelled = false;
    setProvinceLoad('loading');
    setProvinceSearch('');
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
    return () => { cancelled = true; };
  }, []);

  // --- Not-found checks after options load ---------------------------------
  useEffect(() => {
    if (v.provinceId && provinceLoad === 'idle' && provinceOptions.length > 0) {
      setProvinceNotFound(!provinceOptions.some(o => o.id === v.provinceId));
    } else {
      setProvinceNotFound(false);
    }
  }, [v.provinceId, provinceOptions, provinceLoad]);

  useEffect(() => {
    if (v.regencyId && regencyLoad === 'idle' && regencyOptions.length > 0) {
      setRegencyNotFound(!regencyOptions.some(o => o.id === v.regencyId));
    } else {
      setRegencyNotFound(false);
    }
  }, [v.regencyId, regencyOptions, regencyLoad]);

  useEffect(() => {
    if (v.districtId && districtLoad === 'idle' && districtOptions.length > 0) {
      setDistrictNotFound(!districtOptions.some(o => o.id === v.districtId));
    } else {
      setDistrictNotFound(false);
    }
  }, [v.districtId, districtOptions, districtLoad]);

  useEffect(() => {
    if (v.villageId && villageLoad === 'idle' && villageOptions.length > 0) {
      setVillageNotFound(!villageOptions.some(o => o.id === v.villageId));
    } else {
      setVillageNotFound(false);
    }
  }, [v.villageId, villageOptions, villageLoad]);

  // --- Edit-hydration: external value → load children ---------------------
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

  // --- Change handlers -----------------------------------------------------
  function handleProvinceChange(provinceId: string) {
    onChange({ provinceId, regencyId: null, districtId: null, villageId: null });
    setRegencyOptions([]);
    setDistrictOptions([]);
    setVillageOptions([]);
    setDistrictLoad('idle');
    setVillageLoad('idle');
    setDistrictLoadedFor(null);
    setVillageLoadedFor(null);
    setRegencySearch('');
    setDistrictSearch('');
    setVillageSearch('');
    setRegencyNotFound(false);
    setDistrictNotFound(false);
    setVillageNotFound(false);
    setErrors(prev => ({
      ...prev,
      regencyId: undefined,
      districtId: undefined,
      villageId: undefined,
    }));
    setRegencyLoadedFor(provinceId);
    loadRegency(provinceId);
    setProvinceSearch('');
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
    setDistrictSearch('');
    setVillageSearch('');
    setDistrictNotFound(false);
    setVillageNotFound(false);
    setErrors(prev => ({
      ...prev,
      districtId: undefined,
      villageId: undefined,
    }));
    setDistrictLoadedFor(regencyId);
    loadDistrict(regencyId);
    setRegencySearch('');
  }

  function handleDistrictChange(districtId: string) {
    onChange({
      provinceId: v.provinceId,
      regencyId: v.regencyId,
      districtId,
      villageId: null,
    });
    setVillageOptions([]);
    setVillageNotFound(false);
    setVillageSearch('');
    setVillageLoadedFor(districtId);
    loadVillage(districtId);
    setDistrictSearch('');
  }

  function handleVillageChange(villageId: string) {
    onChange({
      provinceId: v.provinceId,
      regencyId: v.regencyId,
      districtId: v.districtId,
      villageId,
    });
    setVillageSearch('');
  }

  // --- Derived state -------------------------------------------------------
  const provinceReady = Boolean(v.provinceId);
  const regencyReady = provinceReady && Boolean(v.regencyId);
  const districtReady = regencyReady && Boolean(v.districtId);

  const provinceDisabled = disabled || provinceLoad === 'loading' || provinceLoad === 'empty';
  const regencyDisabled =
    disabled || !provinceReady || regencyLoad === 'loading' || regencyLoad === 'empty';
  const districtDisabled =
    disabled || !regencyReady || districtLoad === 'loading' || districtLoad === 'empty';
  const villageDisabled =
    disabled || !districtReady || villageLoad === 'loading' || villageLoad === 'empty';

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className="grid min-[900px]:grid-cols-2 grid-cols-1 gap-5">
      {/* ── Provinsi ────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="region-province" className="text-sm font-medium text-[#182230]">
          Provinsi
        </label>

        {provinceNotFound ? (
          <NotFoundFallback
            id="region-province"
            storedId={v.provinceId!}
            onReselect={() =>
              onChange({ provinceId: null, regencyId: null, districtId: null, villageId: null })
            }
          />
        ) : (
          <Select
            value={v.provinceId ?? undefined}
            onValueChange={handleProvinceChange}
            disabled={provinceDisabled}
            name="provinceId"
          >
            <SelectTrigger id="region-province" aria-label="Provinsi">
              <SelectValue
                placeholder={loadingPlaceholder(provinceLoad, 'Pilih provinsi')}
              />
            </SelectTrigger>
            <SelectContent>
              <SearchInput
                value={provinceSearch}
                onChange={setProvinceSearch}
                placeholder="Cari provinsi…"
              />
              {filteredProvince.length === 0 && provinceSearch ? (
                <NoResultItem />
              ) : (
                filteredProvince.map(item => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        )}

        {provinceLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">Memuat provinsi…</p>
        )}
        {errors.provinceId && <FieldError>{errors.provinceId}</FieldError>}
      </div>

      {/* ── Kabupaten / Kota ────────────────────────────────────────── */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="region-regency" className="text-sm font-medium text-[#182230]">
          Kabupaten / Kota
        </label>

        {regencyNotFound ? (
          <NotFoundFallback
            id="region-regency"
            storedId={v.regencyId!}
            onReselect={() =>
              onChange({
                provinceId: v.provinceId,
                regencyId: null,
                districtId: null,
                villageId: null,
              })
            }
          />
        ) : (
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
                    : loadingPlaceholder(regencyLoad, 'Pilih kabupaten')
                }
              />
            </SelectTrigger>
            <SelectContent>
              <SearchInput
                value={regencySearch}
                onChange={setRegencySearch}
                placeholder="Cari kabupaten…"
              />
              {filteredRegency.length === 0 && regencySearch ? (
                <NoResultItem />
              ) : (
                filteredRegency.map(item => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        )}

        {regencyLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">Memuat kabupaten…</p>
        )}
        {errors.regencyId && <FieldError>{errors.regencyId}</FieldError>}
      </div>

      {/* ── Kecamatan ───────────────────────────────────────────────── */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="region-district" className="text-sm font-medium text-[#182230]">
          Kecamatan
        </label>

        {districtNotFound ? (
          <NotFoundFallback
            id="region-district"
            storedId={v.districtId!}
            onReselect={() =>
              onChange({
                provinceId: v.provinceId,
                regencyId: v.regencyId,
                districtId: null,
                villageId: null,
              })
            }
          />
        ) : (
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
                    : loadingPlaceholder(districtLoad, 'Pilih kecamatan')
                }
              />
            </SelectTrigger>
            <SelectContent>
              <SearchInput
                value={districtSearch}
                onChange={setDistrictSearch}
                placeholder="Cari kecamatan…"
              />
              {filteredDistrict.length === 0 && districtSearch ? (
                <NoResultItem />
              ) : (
                filteredDistrict.map(item => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        )}

        {districtLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">Memuat kecamatan…</p>
        )}
        {errors.districtId && <FieldError>{errors.districtId}</FieldError>}
      </div>

      {/* ── Kelurahan / Desa ────────────────────────────────────────── */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="region-village" className="text-sm font-medium text-[#182230]">
          Kelurahan / Desa
        </label>

        {villageNotFound ? (
          <NotFoundFallback
            id="region-village"
            storedId={v.villageId!}
            onReselect={() =>
              onChange({
                provinceId: v.provinceId,
                regencyId: v.regencyId,
                districtId: v.districtId,
                villageId: null,
              })
            }
          />
        ) : (
          <Select
            value={v.villageId ?? undefined}
            onValueChange={handleVillageChange}
            disabled={villageDisabled}
            name="villageId"
          >
            <SelectTrigger id="region-village" aria-label="Kelurahan">
              <SelectValue
                placeholder={
                  !districtReady
                    ? 'Pilih kecamatan dulu'
                    : loadingPlaceholder(villageLoad, 'Pilih kelurahan')
                }
              />
            </SelectTrigger>
            <SelectContent>
              <SearchInput
                value={villageSearch}
                onChange={setVillageSearch}
                placeholder="Cari kelurahan…"
              />
              {filteredVillage.length === 0 && villageSearch ? (
                <NoResultItem />
              ) : (
                filteredVillage.map(item => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        )}

        {villageLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">Memuat kelurahan…</p>
        )}
        {errors.villageId && <FieldError>{errors.villageId}</FieldError>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

/** Shown when stored id is not found in loaded options (Req 4.11). */
function NotFoundFallback({
  id,
  storedId,
  onReselect,
}: {
  id: string;
  storedId: string;
  onReselect: () => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div
        id={id}
        className="flex h-11 w-full items-center rounded-[10px] border border-[#f5c3b8] bg-[#fff6f5] px-3 text-[14px] text-[#9aa3ad]"
      >
        {storedId}
      </div>
      <p className="text-xs text-[#a52b22]">
        Data wilayah tidak ditemukan, silakan pilih ulang.{' '}
        <button
          type="button"
          onClick={onReselect}
          className="underline text-[#0f6d5f] hover:text-[#0a5248]"
        >
          Reset
        </button>
      </p>
    </div>
  );
}

/** Empty-search result indicator. */
function NoResultItem() {
  return (
    <div className="px-3 py-2 text-[13px] text-[#9aa3ad] select-none">Tidak ada hasil</div>
  );
}

/** Placeholder text based on load state. */
function loadingPlaceholder(state: LoadState, defaultText: string): string {
  if (state === 'loading') return 'Memuat…';
  if (state === 'empty') return 'Tidak ada data';
  return defaultText;
}

export default RegionCascadeSearchable;
