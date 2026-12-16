/** Feature: master-pelanggan, Task 9.1 */
'use client';

import { useEffect, useRef, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { PatternFormat } from 'react-number-format';
import Link from 'next/link';
import { toast } from 'sonner';

import { customerSchema, type CustomerInput } from '@/features/customers/schemas';
import type { CustomerRow } from '@/features/customers/types';
import { apiFetch } from '@/core/auth/client';
import { WilayahCascadeSearchable } from '@/features/wilayah/components/WilayahCascadeSearchable';
import { useCustomerGroups } from '@/features/customer-groups/hooks/useCustomerGroups';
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
  mode: 'tambah' | 'edit';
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

export function CustomerFormDialog({
  mode,
  open,
  onOpenChange,
  record,
  onSuccess,
}: CustomerFormDialogProps) {
  const { groups, isLoading: groupsLoading, error: groupsError, refetch: refetchGroups } = useCustomerGroups();

  // --- Next-code state (tambah mode only) ----------------------------------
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
    watch,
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
      provinsiId: null,
      kabupatenId: null,
      kecamatanId: null,
      kelurahanId: null,
      customerGroupId: '',
      discountType: undefined,
    },
  });

  // --- Wilayah value for WilayahCascadeSearchable --------------------------
  const provinsiId = watch('provinsiId') ?? null;
  const kabupatenId = watch('kabupatenId') ?? null;
  const kecamatanId = watch('kecamatanId') ?? null;
  const kelurahanId = watch('kelurahanId') ?? null;

  // --- On open: hydrate form or fetch next-code ----------------------------
  useEffect(() => {
    if (!open) {
      // Reset state when dialog closes
      setSubmitError(null);
      setRecordDeleted(false);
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
        provinsiId: record.provinsiId ?? null,
        kabupatenId: record.kabupatenId ?? null,
        kecamatanId: record.kecamatanId ?? null,
        kelurahanId: record.kelurahanId ?? null,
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
    } else if (mode === 'tambah') {
      // Reset to empty
      reset({
        name: '',
        address: '',
        phone: '',
        email: '',
        provinsiId: null,
        kabupatenId: null,
        kecamatanId: null,
        kelurahanId: null,
        customerGroupId: '',
        discountType: undefined,
      });

      // Fetch next code
      setNextCodeLoading(true);
      setNextCode('');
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
        mode === 'tambah'
          ? '/api/customers'
          : `/api/customers/${record!.id}`;
      const method = mode === 'tambah' ? 'POST' : 'PATCH';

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
      const label = mode === 'tambah' ? 'ditambahkan' : 'diperbarui';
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
            {mode === 'tambah' ? 'Tambah Pelanggan' : 'Ubah Pelanggan'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'tambah'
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
          {/* ── Kode ──────────────────────────────────────────────────── */}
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

          {/* ── Nama ──────────────────────────────────────────────────── */}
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

          {/* ── Alamat ────────────────────────────────────────────────── */}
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

          {/* ── No. Handphone ─────────────────────────────────────────── */}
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

          {/* ── Wilayah ───────────────────────────────────────────────── */}
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-[#182230]">Wilayah</span>
            <WilayahCascadeSearchable
              value={{ provinsiId, kabupatenId, kecamatanId, kelurahanId }}
              onChange={val => {
                setValue('provinsiId', val.provinsiId, { shouldValidate: false });
                setValue('kabupatenId', val.kabupatenId, { shouldValidate: false });
                setValue('kecamatanId', val.kecamatanId, { shouldValidate: false });
                setValue('kelurahanId', val.kelurahanId, { shouldValidate: false });
              }}
              disabled={isSubmitting}
            />
            {/* Wilayah-level errors (from superRefine) */}
            <FieldError>{errors.kabupatenId?.message}</FieldError>
            <FieldError>{errors.kecamatanId?.message}</FieldError>
            <FieldError>{errors.kelurahanId?.message}</FieldError>
          </div>

          {/* ── Grup Pelanggan ────────────────────────────────────────── */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="cfd-group" className="text-sm font-medium text-[#182230]">
              Grup Pelanggan <span className="text-[#a52b22]">*</span>
            </label>
            {groupsError ? (
              <div role="alert" className="flex items-center justify-between gap-3 rounded-[10px] border border-[#f5c3b8] bg-[#fff6f5] px-4 py-3 text-sm text-[#a52b22]">
                <span>{groupsError}</span>
                <button type="button" onClick={() => void refetchGroups()} className="text-xs font-semibold underline">Coba lagi</button>
              </div>
            ) : !groupsLoading && groups.length === 0 ? (
              <div className="rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] px-4 py-3 text-sm text-[#5a6675]">
                Belum ada grup pelanggan.{' '}
                <Link
                  href="/grup-pelanggan"
                  className="text-[#0f6d5f] underline hover:text-[#0a5248]"
                >
                  Tambah grup pelanggan
                </Link>
              </div>
            ) : (
              <Controller
                name="customerGroupId"
                control={control}
                render={({ field }) => (
                  <Select
                    value={field.value || undefined}
                    onValueChange={field.onChange}
                    disabled={isSubmitting || groupsLoading}
                  >
                    <SelectTrigger
                      id="cfd-group"
                      aria-label="Grup Pelanggan"
                      className={errors.customerGroupId ? 'border-[#f5c3b8]' : ''}
                    >
                      <SelectValue
                        placeholder={
                          groupsLoading ? 'Memuat grup…' : 'Pilih grup pelanggan'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {groups.map(g => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.code} — {g.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            )}
            <FieldError>{errors.customerGroupId?.message}</FieldError>
          </div>

          {/* ── Tipe Potongan ─────────────────────────────────────────── */}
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
              {mode === 'tambah' ? 'Tambah' : 'Simpan'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default CustomerFormDialog;
