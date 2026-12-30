'use client';
/** Feature: master-supplier */
import { useEffect, useRef, useState, startTransition } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@/shared/utils/zodResolver';
import { toast } from 'sonner';

import { apiFetch } from '@/core/auth/client';
import { supplierSchema, type SupplierInput } from '@/features/suppliers/schemas';
import type { SupplierRow } from '@/features/suppliers/types';
import { RegionCascadeSearchable } from '@/features/regions/components/RegionCascadeSearchable';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/shared/components/ui/dialog';
import { FieldError } from '@/shared/components/forms/FieldError';
import { Button } from '@/shared/components/ui/button';
import { cn } from '@/shared/utils';

type ApiFieldError = { field: string; message: string };

interface SupplierFormDialogProps {
  mode: 'create' | 'edit';
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  record?: SupplierRow | null;
  onSuccess: () => void;
}

/**
 * Renders the create/edit supplier dialog with validation, region cascade, and REST submission.
 */
export function SupplierFormDialog({
  mode,
  open,
  onOpenChange,
  record,
  onSuccess,
}: SupplierFormDialogProps) {
  const [nextCode, setNextCode] = useState('');
  const [nextCodeLoading, setNextCodeLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const {
    register,
    handleSubmit,
    control,
    setValue,
    reset,
    setError,
    formState: { errors },
  } = useForm<SupplierInput>({
    resolver: zodResolver(supplierSchema),
    defaultValues: {
      name: '',
      address: '',
      phone: '',
      email: '',
      provinceId: null,
      regencyId: null,
      districtId: null,
      villageId: null,
    },
  });

  const provinceId = useWatch({ control, name: 'provinceId' }) ?? null;
  const regencyId = useWatch({ control, name: 'regencyId' }) ?? null;
  const districtId = useWatch({ control, name: 'districtId' }) ?? null;
  const villageId = useWatch({ control, name: 'villageId' }) ?? null;

  // Hydrate on open; fetch the next code for new records.
  useEffect(() => {
    if (!open) {
      startTransition(() => setSubmitError(null));
      return;
    }

    abortRef.current?.abort();
    abortRef.current = new AbortController();
    const signal = abortRef.current.signal;

    if (mode === 'edit' && record) {
      reset({
        name: record.name,
        address: record.address ?? '',
        phone: record.phone ?? '',
        email: record.email ?? '',
        provinceId: record.provinceId ?? null,
        regencyId: record.regencyId ?? null,
        districtId: record.districtId ?? null,
        villageId: record.villageId ?? null,
      });
    } else {
      reset({
        name: '',
        address: '',
        phone: '',
        email: '',
        provinceId: null,
        regencyId: null,
        districtId: null,
        villageId: null,
      });
      startTransition(() => {
        setNextCodeLoading(true);
        setNextCode('');
      });
      (async () => {
        try {
          const res = await apiFetch('/api/suppliers/next-code', { signal });
          if (signal.aborted || !res.ok) return;
          const json = (await res.json()) as { code: string };
          setNextCode(json.code);
        } catch {
          // preview only — the server still assigns the real code
        } finally {
          if (!signal.aborted) setNextCodeLoading(false);
        }
      })();
    }

    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, record?.id]);

  const handleOpenChange = (next: boolean) => {
    if (isSubmitting) return;
    onOpenChange(next);
  };

  async function onSubmit(data: SupplierInput) {
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const url =
        mode === 'create' ? '/api/suppliers' : `/api/suppliers/${record!.id}`;
      const res = await apiFetch(url, {
        method: mode === 'create' ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });

      if (res.status === 400) {
        const json = (await res.json().catch(() => ({}))) as {
          error?: string;
          fields?: ApiFieldError[];
        };
        if (json.fields?.length) {
          for (const { field, message } of json.fields) {
            setError(field as keyof SupplierInput, { message });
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

      const saved = (await res.json()) as SupplierRow;
      toast.success(
        `Supplier "${saved.name}" berhasil ${
          mode === 'create' ? 'ditambahkan' : 'diperbarui'
        }`,
      );
      onSuccess();
      handleOpenChange(false);
    } catch {
      setSubmitError('Terjadi kesalahan jaringan. Coba lagi.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputCls =
    'flex h-11 w-full rounded-[10px] border border-[#cbd2dc] bg-white px-3 py-2 text-[15px] text-[#182230] placeholder:text-[#9aa3ad] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee] disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
  const errorInputCls = 'border-[#f5c3b8] focus:border-[#a52b22] focus:ring-[#fde8e4]';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn(
          'max-h-[90dvh] w-[min(520px,100vw)] max-w-none gap-0 overflow-hidden border border-[#e2e6ec] bg-white p-0 shadow-none',
          'max-sm:inset-0 max-sm:h-[100dvh] max-sm:max-h-none max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none',
        )}
        aria-describedby="supplier-form-description"
      >
        <div className="flex max-h-[90dvh] flex-col max-sm:h-[100dvh] max-sm:max-h-none">
          {/* Header stays put; only the field body scrolls. */}
          <div className="flex-none border-b border-[#e2e6ec] px-5 pb-3 pr-12 pt-5">
            <DialogTitle className="text-[17px] font-semibold text-[#182230]">
              {mode === 'create' ? 'Tambah Supplier' : 'Ubah Supplier'}
            </DialogTitle>
            <DialogDescription
              id="supplier-form-description"
              className="mt-1 text-[13px] text-[#5a6675]"
            >
              {mode === 'create'
                ? 'Supplier baru langsung tersedia pada penerimaan barang.'
                : 'Perbarui data supplier.'}
            </DialogDescription>
          </div>

          <form
            onSubmit={handleSubmit(onSubmit)}
            noValidate
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <div className="grid gap-4">
                <div className="grid gap-1.5">
                  <label className="text-sm font-medium text-[#182230]">
                    Kode Supplier
                  </label>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={
                      mode === 'edit'
                        ? (record?.code ?? '')
                        : nextCodeLoading
                          ? 'Memuat…'
                          : nextCode || '—'
                    }
                    className={`${inputCls} cursor-default bg-[#f7f8fa] text-[#5a6675]`}
                    aria-label="Kode supplier (otomatis)"
                  />
                </div>

                <div className="grid gap-1.5">
                  <label htmlFor="supplier-name" className="text-sm font-medium text-[#182230]">
                    Nama <span className="text-[#a52b22]">*</span>
                  </label>
                  <input
                    id="supplier-name"
                    type="text"
                    placeholder="Contoh: PT Sumber Makmur"
                    {...register('name')}
                    className={`${inputCls} ${errors.name ? errorInputCls : ''}`}
                    autoComplete="off"
                  />
                  <FieldError>{errors.name?.message}</FieldError>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-1.5">
                    <label htmlFor="supplier-phone" className="text-sm font-medium text-[#182230]">
                      Nomor Telepon
                    </label>
                    <input
                      id="supplier-phone"
                      type="tel"
                      inputMode="tel"
                      placeholder="0812 3456 7890"
                      {...register('phone')}
                      className={`${inputCls} ${errors.phone ? errorInputCls : ''}`}
                      autoComplete="tel"
                    />
                    <FieldError>{errors.phone?.message}</FieldError>
                  </div>

                  <div className="grid gap-1.5">
                    <label htmlFor="supplier-email" className="text-sm font-medium text-[#182230]">
                      Email
                    </label>
                    <input
                      id="supplier-email"
                      type="email"
                      placeholder="supplier@contoh.com"
                      {...register('email')}
                      className={`${inputCls} ${errors.email ? errorInputCls : ''}`}
                      autoComplete="email"
                    />
                    <FieldError>{errors.email?.message}</FieldError>
                  </div>
                </div>

                <div className="grid gap-1.5">
                  <label htmlFor="supplier-address" className="text-sm font-medium text-[#182230]">
                    Alamat
                  </label>
                  <textarea
                    id="supplier-address"
                    rows={3}
                    placeholder="Alamat lengkap (opsional)"
                    {...register('address')}
                    className={`${inputCls} h-auto resize-none ${errors.address ? errorInputCls : ''}`}
                  />
                  <FieldError>{errors.address?.message}</FieldError>
                </div>

                <div className="grid gap-1.5 border-t border-[#e2e6ec] pt-4">
                  <span className="text-sm font-medium text-[#182230]">Wilayah</span>
                  <RegionCascadeSearchable
                    value={{ provinceId, regencyId, districtId, villageId }}
                    onChange={(val) => {
                      setValue('provinceId', val.provinceId, { shouldValidate: false });
                      setValue('regencyId', val.regencyId, { shouldValidate: false });
                      setValue('districtId', val.districtId, { shouldValidate: false });
                      setValue('villageId', val.villageId, { shouldValidate: false });
                    }}
                    disabled={isSubmitting}
                  />
                  <FieldError>{errors.regencyId?.message}</FieldError>
                  <FieldError>{errors.districtId?.message}</FieldError>
                  <FieldError>{errors.villageId?.message}</FieldError>
                </div>

                {submitError && (
                  <div
                    role="alert"
                    className="rounded-[10px] border border-[#f5c3b8] bg-[#fff6f5] px-4 py-3 text-sm text-[#a52b22]"
                  >
                    {submitError}
                  </div>
                )}
              </div>
            </div>

            {/* Footer stays visible on mobile. */}
            <div className="flex flex-none justify-end gap-2 border-t border-[#e2e6ec] bg-white px-5 py-3">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => handleOpenChange(false)}
                disabled={isSubmitting}
              >
                Batal
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                isLoading={isSubmitting}
                disabled={isSubmitting}
              >
                {mode === 'create' ? 'Tambah Supplier' : 'Simpan Perubahan'}
              </Button>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
