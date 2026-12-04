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
import { Input } from '@/shared/components/ui/input';
import { FieldError } from '@/shared/components/forms/FieldError';
import type {
  KabupatenItem,
  KecamatanItem,
  KelurahanItem,
  ProvinsiItem,
  WilayahResponse,
  WilayahValue,
} from '@/features/wilayah/types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type LoadState = 'idle' | 'loading' | 'error' | 'empty';
type WilayahErrors = Partial<Record<keyof WilayahValue, string>>;

interface WilayahCascadeSearchableProps {
  value: WilayahValue;
  onChange: (val: WilayahValue) => void;
  disabled?: boolean;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const EMPTY_VALUE: WilayahValue = {
  provinsiId: null,
  kabupatenId: null,
  kecamatanId: null,
  kelurahanId: null,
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
  const body: WilayahResponse<T> = await res.json().catch(() => ({ error: 'Gagal memuat data' }));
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
  onChange: (v: string) => void;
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
export function WilayahCascadeSearchable({
  value,
  onChange,
  disabled = false,
}: WilayahCascadeSearchableProps) {
  const v = value ?? EMPTY_VALUE;

  // --- Options per level ---------------------------------------------------
  const [provinsiOptions, setProvinsiOptions] = useState<ProvinsiItem[]>([]);
  const [kabupatenOptions, setKabupatenOptions] = useState<KabupatenItem[]>([]);
  const [kecamatanOptions, setKecamatanOptions] = useState<KecamatanItem[]>([]);
  const [kelurahanOptions, setKelurahanOptions] = useState<KelurahanItem[]>([]);

  // --- Load states ---------------------------------------------------------
  const [provinsiLoad, setProvinsiLoad] = useState<LoadState>('idle');
  const [kabupatenLoad, setKabupatenLoad] = useState<LoadState>('idle');
  const [kecamatanLoad, setKecamatanLoad] = useState<LoadState>('idle');
  const [kelurahanLoad, setKelurahanLoad] = useState<LoadState>('idle');

  // --- Parent ids tracked to avoid re-fetching same data ------------------
  const [kabupatenLoadedFor, setKabupatenLoadedFor] = useState<string | null>(null);
  const [kecamatanLoadedFor, setKecamatanLoadedFor] = useState<string | null>(null);
  const [kelurahanLoadedFor, setKelurahanLoadedFor] = useState<string | null>(null);

  // --- Errors --------------------------------------------------------------
  const [errors, setErrors] = useState<WilayahErrors>({});

  // --- Search queries per level --------------------------------------------
  const [provinsiSearch, setProvinsiSearch] = useState('');
  const [kabupatenSearch, setKabupatenSearch] = useState('');
  const [kecamatanSearch, setKecamatanSearch] = useState('');
  const [kelurahanSearch, setKelurahanSearch] = useState('');

  // --- Filtered options (derived) ------------------------------------------
  const filteredProvinsi = filterByQuery(provinsiOptions, provinsiSearch);
  const filteredKabupaten = filterByQuery(kabupatenOptions, kabupatenSearch);
  const filteredKecamatan = filterByQuery(kecamatanOptions, kecamatanSearch);
  const filteredKelurahan = filterByQuery(kelurahanOptions, kelurahanSearch);

  // --- Not-found fallback tracking ----------------------------------------
  // After options load, if the stored id doesn't appear in options, show warning.
  const [provinsiNotFound, setProvinsiNotFound] = useState(false);
  const [kabupatenNotFound, setKabupatenNotFound] = useState(false);
  const [kecamatanNotFound, setKecamatanNotFound] = useState(false);
  const [kelurahanNotFound, setKelurahanNotFound] = useState(false);

  // --- Loaders -------------------------------------------------------------
  const loadKabupaten = useCallback(async (provinsiId: string) => {
    setKabupatenLoad('loading');
    setKabupatenSearch('');
    setKabupatenNotFound(false);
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
    setKecamatanSearch('');
    setKecamatanNotFound(false);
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
    setKelurahanSearch('');
    setKelurahanNotFound(false);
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

  // --- Initial: load provinsi on mount -------------------------------------
  useEffect(() => {
    let cancelled = false;
    setProvinsiLoad('loading');
    setProvinsiSearch('');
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
    return () => { cancelled = true; };
  }, []);

  // --- Not-found checks after options load ---------------------------------
  useEffect(() => {
    if (v.provinsiId && provinsiLoad === 'idle' && provinsiOptions.length > 0) {
      setProvinsiNotFound(!provinsiOptions.some(o => o.id === v.provinsiId));
    } else {
      setProvinsiNotFound(false);
    }
  }, [v.provinsiId, provinsiOptions, provinsiLoad]);

  useEffect(() => {
    if (v.kabupatenId && kabupatenLoad === 'idle' && kabupatenOptions.length > 0) {
      setKabupatenNotFound(!kabupatenOptions.some(o => o.id === v.kabupatenId));
    } else {
      setKabupatenNotFound(false);
    }
  }, [v.kabupatenId, kabupatenOptions, kabupatenLoad]);

  useEffect(() => {
    if (v.kecamatanId && kecamatanLoad === 'idle' && kecamatanOptions.length > 0) {
      setKecamatanNotFound(!kecamatanOptions.some(o => o.id === v.kecamatanId));
    } else {
      setKecamatanNotFound(false);
    }
  }, [v.kecamatanId, kecamatanOptions, kecamatanLoad]);

  useEffect(() => {
    if (v.kelurahanId && kelurahanLoad === 'idle' && kelurahanOptions.length > 0) {
      setKelurahanNotFound(!kelurahanOptions.some(o => o.id === v.kelurahanId));
    } else {
      setKelurahanNotFound(false);
    }
  }, [v.kelurahanId, kelurahanOptions, kelurahanLoad]);

  // --- Edit-hydration: external value → load children ---------------------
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

  // --- Change handlers -----------------------------------------------------
  function handleProvinsiChange(provinsiId: string) {
    onChange({ provinsiId, kabupatenId: null, kecamatanId: null, kelurahanId: null });
    setKabupatenOptions([]);
    setKecamatanOptions([]);
    setKelurahanOptions([]);
    setKecamatanLoad('idle');
    setKelurahanLoad('idle');
    setKecamatanLoadedFor(null);
    setKelurahanLoadedFor(null);
    setKabupatenSearch('');
    setKecamatanSearch('');
    setKelurahanSearch('');
    setKabupatenNotFound(false);
    setKecamatanNotFound(false);
    setKelurahanNotFound(false);
    setErrors(prev => ({
      ...prev,
      kabupatenId: undefined,
      kecamatanId: undefined,
      kelurahanId: undefined,
    }));
    setKabupatenLoadedFor(provinsiId);
    loadKabupaten(provinsiId);
    setProvinsiSearch('');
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
    setKecamatanSearch('');
    setKelurahanSearch('');
    setKecamatanNotFound(false);
    setKelurahanNotFound(false);
    setErrors(prev => ({
      ...prev,
      kecamatanId: undefined,
      kelurahanId: undefined,
    }));
    setKecamatanLoadedFor(kabupatenId);
    loadKecamatan(kabupatenId);
    setKabupatenSearch('');
  }

  function handleKecamatanChange(kecamatanId: string) {
    onChange({
      provinsiId: v.provinsiId,
      kabupatenId: v.kabupatenId,
      kecamatanId,
      kelurahanId: null,
    });
    setKelurahanOptions([]);
    setKelurahanNotFound(false);
    setKelurahanSearch('');
    setKelurahanLoadedFor(kecamatanId);
    loadKelurahan(kecamatanId);
    setKecamatanSearch('');
  }

  function handleKelurahanChange(kelurahanId: string) {
    onChange({
      provinsiId: v.provinsiId,
      kabupatenId: v.kabupatenId,
      kecamatanId: v.kecamatanId,
      kelurahanId,
    });
    setKelurahanSearch('');
  }

  // --- Derived state -------------------------------------------------------
  const provinsiReady = Boolean(v.provinsiId);
  const kabupatenReady = provinsiReady && Boolean(v.kabupatenId);
  const kecamatanReady = kabupatenReady && Boolean(v.kecamatanId);

  const provinsiDisabled = disabled || provinsiLoad === 'loading' || provinsiLoad === 'empty';
  const kabupatenDisabled =
    disabled || !provinsiReady || kabupatenLoad === 'loading' || kabupatenLoad === 'empty';
  const kecamatanDisabled =
    disabled || !kabupatenReady || kecamatanLoad === 'loading' || kecamatanLoad === 'empty';
  const kelurahanDisabled =
    disabled || !kecamatanReady || kelurahanLoad === 'loading' || kelurahanLoad === 'empty';

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className="grid min-[900px]:grid-cols-2 grid-cols-1 gap-5">
      {/* ── Provinsi ────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="wilayah-provinsi" className="text-sm font-medium text-[#182230]">
          Provinsi
        </label>

        {provinsiNotFound ? (
          <NotFoundFallback
            id="wilayah-provinsi"
            storedId={v.provinsiId!}
            onReselect={() =>
              onChange({ provinsiId: null, kabupatenId: null, kecamatanId: null, kelurahanId: null })
            }
          />
        ) : (
          <Select
            value={v.provinsiId ?? undefined}
            onValueChange={handleProvinsiChange}
            disabled={provinsiDisabled}
            name="provinsiId"
          >
            <SelectTrigger id="wilayah-provinsi" aria-label="Provinsi">
              <SelectValue
                placeholder={loadingPlaceholder(provinsiLoad, 'Pilih provinsi')}
              />
            </SelectTrigger>
            <SelectContent>
              <SearchInput
                value={provinsiSearch}
                onChange={setProvinsiSearch}
                placeholder="Cari provinsi…"
              />
              {filteredProvinsi.length === 0 && provinsiSearch ? (
                <NoResultItem />
              ) : (
                filteredProvinsi.map(item => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        )}

        {provinsiLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">Memuat provinsi…</p>
        )}
        {errors.provinsiId && <FieldError>{errors.provinsiId}</FieldError>}
      </div>

      {/* ── Kabupaten / Kota ────────────────────────────────────────── */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="wilayah-kabupaten" className="text-sm font-medium text-[#182230]">
          Kabupaten / Kota
        </label>

        {kabupatenNotFound ? (
          <NotFoundFallback
            id="wilayah-kabupaten"
            storedId={v.kabupatenId!}
            onReselect={() =>
              onChange({
                provinsiId: v.provinsiId,
                kabupatenId: null,
                kecamatanId: null,
                kelurahanId: null,
              })
            }
          />
        ) : (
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
                    : loadingPlaceholder(kabupatenLoad, 'Pilih kabupaten')
                }
              />
            </SelectTrigger>
            <SelectContent>
              <SearchInput
                value={kabupatenSearch}
                onChange={setKabupatenSearch}
                placeholder="Cari kabupaten…"
              />
              {filteredKabupaten.length === 0 && kabupatenSearch ? (
                <NoResultItem />
              ) : (
                filteredKabupaten.map(item => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        )}

        {kabupatenLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">Memuat kabupaten…</p>
        )}
        {errors.kabupatenId && <FieldError>{errors.kabupatenId}</FieldError>}
      </div>

      {/* ── Kecamatan ───────────────────────────────────────────────── */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="wilayah-kecamatan" className="text-sm font-medium text-[#182230]">
          Kecamatan
        </label>

        {kecamatanNotFound ? (
          <NotFoundFallback
            id="wilayah-kecamatan"
            storedId={v.kecamatanId!}
            onReselect={() =>
              onChange({
                provinsiId: v.provinsiId,
                kabupatenId: v.kabupatenId,
                kecamatanId: null,
                kelurahanId: null,
              })
            }
          />
        ) : (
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
                    : loadingPlaceholder(kecamatanLoad, 'Pilih kecamatan')
                }
              />
            </SelectTrigger>
            <SelectContent>
              <SearchInput
                value={kecamatanSearch}
                onChange={setKecamatanSearch}
                placeholder="Cari kecamatan…"
              />
              {filteredKecamatan.length === 0 && kecamatanSearch ? (
                <NoResultItem />
              ) : (
                filteredKecamatan.map(item => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        )}

        {kecamatanLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">Memuat kecamatan…</p>
        )}
        {errors.kecamatanId && <FieldError>{errors.kecamatanId}</FieldError>}
      </div>

      {/* ── Kelurahan / Desa ────────────────────────────────────────── */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="wilayah-kelurahan" className="text-sm font-medium text-[#182230]">
          Kelurahan / Desa
        </label>

        {kelurahanNotFound ? (
          <NotFoundFallback
            id="wilayah-kelurahan"
            storedId={v.kelurahanId!}
            onReselect={() =>
              onChange({
                provinsiId: v.provinsiId,
                kabupatenId: v.kabupatenId,
                kecamatanId: v.kecamatanId,
                kelurahanId: null,
              })
            }
          />
        ) : (
          <Select
            value={v.kelurahanId ?? undefined}
            onValueChange={handleKelurahanChange}
            disabled={kelurahanDisabled}
            name="kelurahanId"
          >
            <SelectTrigger id="wilayah-kelurahan" aria-label="Kelurahan">
              <SelectValue
                placeholder={
                  !kecamatanReady
                    ? 'Pilih kecamatan dulu'
                    : loadingPlaceholder(kelurahanLoad, 'Pilih kelurahan')
                }
              />
            </SelectTrigger>
            <SelectContent>
              <SearchInput
                value={kelurahanSearch}
                onChange={setKelurahanSearch}
                placeholder="Cari kelurahan…"
              />
              {filteredKelurahan.length === 0 && kelurahanSearch ? (
                <NoResultItem />
              ) : (
                filteredKelurahan.map(item => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        )}

        {kelurahanLoad === 'loading' && (
          <p className="text-xs text-[#5a6675]" role="status">Memuat kelurahan…</p>
        )}
        {errors.kelurahanId && <FieldError>{errors.kelurahanId}</FieldError>}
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

export default WilayahCascadeSearchable;
