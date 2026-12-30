/** Feature: master-customers, Task 9.1 */
'use client';

import { useEffect, useRef, useState, startTransition } from 'react';
import { useForm, useWatch, Controller } from 'react-hook-form';
import { zodResolver } from '@/shared/utils/zodResolver';
import { PatternFormat } from 'react-number-format';
import { toast } from 'sonner';

import { customerSchema, type CustomerInput } from '@/features/customers/schemas';
import type { CustomerRow } from '@/features/customers/types';
import { apiFetch } from '@/core/auth/client';
import { RegionCascadeSearchable } from '@/features/regions/components/RegionCascadeSearchable';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/shared/components/ui/dialog';
import { FieldError } from '@/shared/components/forms/FieldError';
import { Button } from '@/shared/components/ui/button';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CustomerFormDialogProps {
  mode: 'create' | 'edit';
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  record?: CustomerRow | null;
  onSuccess: () => void;
}

type ApiFieldError = { field: string; message: string };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Strip all non-digit characters for phone storage. */
function stripNonDigits(value: string): string {
  // Preserve leading '+' for +62 numbers
  if (value.startsWith('+')) {
    return '+' + value.slice(1).replace(/\D/g, '');
  }
  return value.replace(/\D/g, '');
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * Renders the create/edit customer dialog with validation, region cascade, and REST submission.
 */
export function CustomerFormDialog({
  mode,
  open,
  onOpenChange,
  record,
  onSuccess,
}: CustomerFormDialogProps) {
  // --- Next-code state (create mode only) -----------------------------------
  const [nextCode, setNextCode] = useState<string>('');
  const [nextCodeLoading, setNextCodeLoading] = useState(false);

  // --- Record-not-found state (edit mode) ----------------------------------
  const [recordDeleted, setRecordDeleted] = useState(false);

  // --- Global submit error (non-field) -------------------------------------
  const [submitError, setSubmitError] = useState<string | null>(null);

  // --- Submitting flag -----------------------------------------------------
  const [isSubmitting, setIsSubmitting] = useState(false);

  // --- Abort ref for async ops tied to dialog lifetime --------------------
  const abortRef = useRef<AbortController | null>(null);

  // --- RHF setup -----------------------------------------------------------
  const {
    register,
    handleSubmit,
    control,
    setValue,
    reset,
    setError,
    formState: { errors },
  } = useForm<CustomerInput>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      name: '',
      address: '',
      phone: '',
      email: '',
      provinceId: null,
      regencyId: null,
      districtId: null,
      villageId: null,
      customerGroupId: '',
      discountType: undefined,
    },
  });

  // --- Region value for RegionCascadeSearchable -----------------------------
  const provinceId = useWatch({ control, name: 'provinceId' }) ?? null;
  const regencyId = useWatch({ control, name: 'regencyId' }) ?? null;
  const districtId = useWatch({ control, name: 'districtId' }) ?? null;
  const villageId = useWatch({ control, name: 'villageId' }) ?? null;

  // --- On open: hydrate form or fetch next-code ----------------------------
  useEffect(() => {
    if (!open) {
      // Reset state when dialog closes
      startTransition(() => {
        setSubmitError(null);
        setRecordDeleted(false);
      });
      return;
    }

    // Abort any in-flight requests from prior open
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    const signal = abortRef.current.signal;

    if (mode === 'edit' && record) {
      // Hydrate form with existing record
      reset({
        name: record.name,
        address: record.address ?? '',
        phone: record.phone,
        email: record.email ?? '',
        provinceId: record.provinceId ?? null,
        regencyId: record.regencyId ?? null,
        districtId: record.districtId ?? null,
        villageId: record.villageId ?? null,
        customerGroupId: record.customerGroupId,
        discountType: record.discountType,
      });

      // Verify record still exists
      (async () => {
        try {
          const res = await apiFetch(`/api/customers/${record.id}`, { signal });
          if (signal.aborted) return;
          if (res.status === 404) {
            setRecordDeleted(true);
          }
        } catch {
          // ignore abort or network errors — don't block editing
        }
      })();
    } else if (mode === 'create') {
      // Reset to empty
      reset({
        name: '',
        address: '',
        phone: '',
        email: '',
        provinceId: null,
        regencyId: null,
        districtId: null,
        villageId: null,
        customerGroupId: '',
        discountType: undefined,
      });

      // Fetch next code
      startTransition(() => {
        setNextCodeLoading(true);
        setNextCode('');
      });
      (async () => {
        try {
          const res = await apiFetch('/api/customers/next-code', { signal });
          if (signal.aborted) return;
          if (res.ok) {
            const json = await res.json() as { code: string };
            setNextCode(json.code);
          }
        } catch {
          // non-blocking; next-code is preview only
        } finally {
          if (!signal.aborted) setNextCodeLoading(false);
        }
      })();
    }

    return () => { abortRef.current?.abort(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, record?.id]);

  // --- Submit handler ------------------------------------------------------
  async function onSubmit(data: CustomerInput) {
    if (recordDeleted) {
      setSubmitError('Record tidak lagi tersedia');
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const url =
        mode === 'create'
          ? '/api/customers'
          : `/api/customers/${record!.id}`;
      const method = mode === 'create' ? 'POST' : 'PATCH';

      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });

      if (res.status === 404) {
        setRecordDeleted(true);
        setSubmitError('Record tidak lagi tersedia');
        return;
      }

      if (res.status === 409) {
        const json = await res.json().catch(() => ({})) as { field?: string };
        if (json.field === 'code') {
          setSubmitError('Gagal generate kode unik');
        } else {
          setSubmitError('Konflik data — coba lagi');
        }
        return;
      }

      if (res.status === 400) {
        const json = await res.json().catch(() => ({})) as {
          error?: string;
          fields?: ApiFieldError[];
        };
        if (json.fields?.length) {
          for (const { field, message } of json.fields) {
            setError(field as keyof CustomerInput, { message });
          }
        } else {
          setSubmitError(json.error ?? 'Data tidak valid');
        }
        return;
      }

      if (!res.ok) {
        setSubmitError('Terjadi kesalahan. Coba lagi.');
        return;
      }

      const saved = await res.json() as CustomerRow;
      const label = mode === 'create' ? 'ditambahkan' : 'diperbarui';
      toast.success(`Pelanggan "${saved.name}" berhasil ${label}`);

      onSuccess();
      onOpenChange(false);

    } finally {
      setIsSubmitting(false);
    }
  }

  // --- Shared field class --------------------------------------------------
  const inputCls =
    'flex h-11 w-full rounded-[10px] border border-[#cbd2dc] bg-white px-3 py-2 text-[15px] text-[#182230] placeholder:text-[#9aa3ad] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee] disabled:opacity-50 disabled:cursor-not-allowed transition-colors';

  const errorInputCls = 'border-[#f5c3b8] focus:border-[#a52b22] focus:ring-[#fde8e4]';

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? 'Tambah Pelanggan' : 'Ubah Pelanggan'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'create'
              ? 'Isi data pelanggan baru.'
              : 'Perbarui data pelanggan.'}
          </DialogDescription>
        </DialogHeader>

        {/* Record deleted warning */}
        {recordDeleted && (
          <div
            role="alert"
            className="rounded-[10px] border border-[#f5c3b8] bg-[#fff6f5] px-4 py-3 text-sm text-[#a52b22]"
          >
            Record tidak lagi tersedia. Data ini sudah dihapus.
          </div>
        )}

        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="flex flex-col gap-5 mt-1"
        >
          {/* ── Code ──────────────────────────────────────────────────── */}
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[#182230]">
              Kode Pelanggan
            </label>
            <input
              type="text"
              readOnly
              value={
                mode === 'edit'
                  ? (record?.code ?? '')
                  : nextCodeLoading
                  ? 'Memuat…'
                  : (nextCode || '—')
              }
              className={`${inputCls} bg-[#f7f8fa] text-[#5a6675] cursor-default`}
              aria-label="Kode pelanggan (otomatis)"
            />
          </div>

          {/* ── Name ──────────────────────────────────────────────────── */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="cfd-name" className="text-sm font-medium text-[#182230]">
              Nama <span className="text-[#a52b22]">*</span>
            </label>
            <input
              id="cfd-name"
              type="text"
              placeholder="Nama lengkap pelanggan"
              {...register('name')}
              className={`${inputCls} ${errors.name ? errorInputCls : ''}`}
              autoComplete="off"
            />
            <FieldError>{errors.name?.message}</FieldError>
          </div>

          {/* ── Address ───────────────────────────────────────────────── */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="cfd-address" className="text-sm font-medium text-[#182230]">
              Alamat
            </label>
            <textarea
              id="cfd-address"
              rows={3}
              placeholder="Alamat lengkap (opsional)"
              {...register('address')}
              className={`${inputCls} h-auto resize-none ${errors.address ? errorInputCls : ''}`}
            />
            <FieldError>{errors.address?.message}</FieldError>
          </div>

          {/* ── Phone Number ──────────────────────────────────────────── */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="cfd-phone" className="text-sm font-medium text-[#182230]">
              No. Handphone <span className="text-[#a52b22]">*</span>
            </label>
            <Controller
              name="phone"
              control={control}
              render={({ field }) => (
                <PatternFormat
                  id="cfd-phone"
                  format="#### #### #####"
                  allowEmptyFormatting={false}
                  mask="_"
                  inputMode="numeric"
                  placeholder="08xx xxxx xxxxx"
                  value={field.value ?? ''}
                  onValueChange={values => {
                    // Store the raw value (stripping formatting spaces)
                    // but preserve leading digits faithfully
                    setValue('phone', stripNonDigits(values.value), {
                      shouldValidate: false,
                    });
                  }}
                  onBlur={field.onBlur}
                  className={`${inputCls} ${errors.phone ? errorInputCls : ''}`}
                  autoComplete="tel"
                />
              )}
            />
            <FieldError>{errors.phone?.message}</FieldError>
          </div>

          {/* ── Email ─────────────────────────────────────────────────── */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="cfd-email" className="text-sm font-medium text-[#182230]">
              Email
            </label>
            <input
              id="cfd-email"
              type="email"
              placeholder="email@contoh.com (opsional)"
              {...register('email')}
              className={`${inputCls} ${errors.email ? errorInputCls : ''}`}
              autoComplete="email"
            />
            <FieldError>{errors.email?.message}</FieldError>
          </div>

          {/* ── Region ────────────────────────────────────────────────── */}
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-[#182230]">Wilayah</span>
            <RegionCascadeSearchable
              value={{ provinceId, regencyId, districtId, villageId }}
              onChange={val => {
                setValue('provinceId', val.provinceId, { shouldValidate: false });
                setValue('regencyId', val.regencyId, { shouldValidate: false });
                setValue('districtId', val.districtId, { shouldValidate: false });
                setValue('villageId', val.villageId, { shouldValidate: false });
              }}
              disabled={isSubmitting}
            />
            {/* Region-level errors (from superRefine) */}
            <FieldError>{errors.regencyId?.message}</FieldError>
            <FieldError>{errors.districtId?.message}</FieldError>
            <FieldError>{errors.villageId?.message}</FieldError>
          </div>

          {/* ── Customer Group ────────────────────────────────────────── */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="cfd-group" className="text-sm font-medium text-[#182230]">
              Grup Pelanggan <span className="text-[#a52b22]">*</span>
            </label>
            <Controller
              name="customerGroupId"
              control={control}
              render={({ field }) => (
                <AsyncSearchableSelect<{ id: string; code: string; name: string }>
                  id="cfd-group"
                  endpoint="/api/customer-groups"
                  value={field.value || '__none__'}
                  onValueChange={(value) => field.onChange(value === '__none__' ? '' : value)}
                  leadingOptions={[{ value: '__none__', label: '-- Pilih Grup Pelanggan --' }]}
                  mapOption={(group) => ({ value: group.id, label: `${group.code} — ${group.name}` })}
                  disabled={isSubmitting}
                  searchPlaceholder="Cari grup pelanggan…"
                  emptyMessage="Grup pelanggan tidak ditemukan."
                  ariaLabel="Grup Pelanggan"
                  className={errors.customerGroupId ? 'border-[#f5c3b8]' : ''}
                />
              )}
            />
            <FieldError>{errors.customerGroupId?.message}</FieldError>
          </div>

          {/* ── Discount Type ─────────────────────────────────────────── */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="cfd-discount" className="text-sm font-medium text-[#182230]">
              Tipe Potongan <span className="text-[#a52b22]">*</span>
            </label>
            <Controller
              name="discountType"
              control={control}
              render={({ field }) => (
                <Select
                  value={field.value || undefined}
                  onValueChange={field.onChange}
                  disabled={isSubmitting}
                >
                  <SelectTrigger
                    id="cfd-discount"
                    aria-label="Tipe Potongan"
                    className={errors.discountType ? 'border-[#f5c3b8]' : ''}
                  >
                    <SelectValue placeholder="Pilih tipe potongan" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PER_ITEM">
                      Pot. Grup Per Item
                    </SelectItem>
                    <SelectItem value="PER_FAKTUR">
                      Pot. Grup Per Faktur
                    </SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
            <FieldError>{errors.discountType?.message}</FieldError>
          </div>

          {/* ── Global error ──────────────────────────────────────────── */}
          {submitError && (
            <div
              role="alert"
              className="rounded-[10px] border border-[#f5c3b8] bg-[#fff6f5] px-4 py-3 text-sm text-[#a52b22]"
            >
              {submitError}
            </div>
          )}

          {/* ── Actions ───────────────────────────────────────────────── */}
          <div className="flex justify-end gap-3 pt-1">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={isSubmitting}
              disabled={isSubmitting || recordDeleted}
            >
              {mode === 'create' ? 'Tambah' : 'Simpan'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default CustomerFormDialog;
