/** Feature: master-customers */
'use client';

import { useEffect, useRef, useState, startTransition } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useForm, useWatch, Controller } from 'react-hook-form';
import { zodResolver } from '@/shared/utils/zodResolver';
import { PatternFormat } from 'react-number-format';
import { toast } from 'sonner';
import { ArrowLeft, Loader2 } from 'lucide-react';

import { customerSchema, type CustomerInput } from '@/features/customers/schemas';
import type { CustomerRow } from '@/features/customers/types';
import { apiFetch, decodeSessionRole } from '@/core/auth/client';
import { RegionCascadeSearchable } from '@/features/regions/components/RegionCascadeSearchable';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';
import type { SearchableSelectOption } from '@/shared/components/ui/select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select';
import { FieldError } from '@/shared/components/forms/FieldError';
import { Button } from '@/shared/components/ui/button';

type ApiFieldError = { field: string; message: string };

/** Strip all non-digit characters for phone storage. */
function stripNonDigits(value: string): string {
  if (value.startsWith('+')) {
    return '+' + value.slice(1).replace(/\D/g, '');
  }
  return value.replace(/\D/g, '');
}

export default function EditCustomerPage() {
  const router = useRouter();
  const params = useParams();
  const id = typeof params.id === 'string' ? params.id : (params.id?.[0] ?? '');
  const [selectedGroupOption, setSelectedGroupOption] =
    useState<SearchableSelectOption | null>(null);
  const [selectedGroupDiscount, setSelectedGroupDiscount] = useState(0);

  // --- Role guard -----------------------------------------------------------
  const [roleChecked, setRoleChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const role = decodeSessionRole();
    if (role !== 'admin' && role !== 'owner') {
      router.replace('/');
    } else {
      startTransition(() => setIsAdmin(true));
    }
    startTransition(() => setRoleChecked(true));
  }, [router]);

  // --- Record state ---------------------------------------------------------
  const [record, setRecord] = useState<CustomerRow | null>(null);
  const [recordLoading, setRecordLoading] = useState(true);
  const [recordNotFound, setRecordNotFound] = useState(false);

  // --- Global submit error --------------------------------------------------
  const [submitError, setSubmitError] = useState<string | null>(null);

  // --- Submitting flag ------------------------------------------------------
  const [isSubmitting, setIsSubmitting] = useState(false);

  // --- Abort ref -----------------------------------------------------------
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

  // --- Region values --------------------------------------------------------
  const provinceId = useWatch({ control, name: 'provinceId' }) ?? null;
  const regencyId = useWatch({ control, name: 'regencyId' }) ?? null;
  const districtId = useWatch({ control, name: 'districtId' }) ?? null;
  const villageId = useWatch({ control, name: 'villageId' }) ?? null;

  // --- Conditional discount type -------------------------------------------
  const groupHasDiscount = selectedGroupDiscount > 0;

  // Reset discountType when group changes to one without discount
  useEffect(() => {
    if (!groupHasDiscount) {
      setValue('discountType', undefined, { shouldValidate: false });
    }
  }, [groupHasDiscount, setValue]);

  // --- Fetch record on mount -----------------------------------------------
  useEffect(() => {
    if (!id) return;

    abortRef.current?.abort();
    abortRef.current = new AbortController();
    const signal = abortRef.current.signal;

    startTransition(() => {
      setRecordLoading(true);
      setRecordNotFound(false);
    });

    (async () => {
      try {
        const res = await apiFetch(`/api/customers/${id}`, { signal });
        if (signal.aborted) return;

        if (res.status === 404) {
          setRecordNotFound(true);
          setRecordLoading(false);
          return;
        }

        if (!res.ok) {
          setRecordNotFound(true);
          setRecordLoading(false);
          return;
        }

        const data = await res.json() as CustomerRow & {
          customerGroup?: { code: string; name: string; discount: number | string } | null;
        };
        setRecord(data);
        if (data.customerGroupId && data.customerGroup) {
          setSelectedGroupOption({
            value: data.customerGroupId,
            label: `${data.customerGroup.code} — ${data.customerGroup.name}`,
          });
          setSelectedGroupDiscount(Number(data.customerGroup.discount ?? 0));
        } else {
          setSelectedGroupOption(null);
          setSelectedGroupDiscount(0);
        }

        // Hydrate form
        reset({
          name: data.name,
          address: data.address ?? '',
          phone: data.phone,
          email: data.email ?? '',
          provinceId: data.provinceId ?? null,
          regencyId: data.regencyId ?? null,
          districtId: data.districtId ?? null,
          villageId: data.villageId ?? null,
          customerGroupId: data.customerGroupId ?? '',
          discountType: data.discountType ?? undefined,
        });
      } catch {
        if (!signal.aborted) {
          setRecordNotFound(true);
        }
      } finally {
        if (!signal.aborted) setRecordLoading(false);
      }
    })();

    return () => { abortRef.current?.abort(); };
  }, [id, reset]);

  // --- Submit ---------------------------------------------------------------
  async function onSubmit(data: CustomerInput) {
    if (recordNotFound) {
      setSubmitError('Record tidak lagi tersedia');
      return;
    }

    // Conditional validation: discountType required if group has discount > 0
    if (groupHasDiscount && !data.discountType) {
      setError('discountType', {
        message: 'Tipe potongan wajib dipilih untuk grup dengan potongan',
      });
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      // If group has no discount, omit discountType from payload
      const payload: CustomerInput = groupHasDiscount
        ? data
        : { ...data, discountType: undefined };

      const res = await apiFetch(`/api/customers/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.status === 404) {
        setRecordNotFound(true);
        setSubmitError('Record tidak lagi tersedia');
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
      toast.success(`Pelanggan "${saved.name}" berhasil diperbarui`);


      router.push('/customers');
    } finally {
      setIsSubmitting(false);
    }
  }

  // --- Shared field class --------------------------------------------------
  const inputCls =
    'mt-2 flex h-11 w-full rounded-[10px] border border-[#cbd2dc] bg-white px-3 py-2 text-[15px] text-[#182230] placeholder:text-[#9aa3ad] focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee] disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
  const errorInputCls = 'border-[#f5c3b8] focus:border-[#a52b22] focus:ring-[#fde8e4]';

  // --- Guard ----------------------------------------------------------------
  if (!roleChecked || !isAdmin) return null;

  // --- Loading state --------------------------------------------------------
  if (recordLoading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-6">
        <div className="flex items-center justify-center py-20 text-[#5a6675]">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          Memuat data pelanggan…
        </div>
      </div>
    );
  }

  // --- Not found state ------------------------------------------------------
  if (recordNotFound) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-6">
        <div className="mb-5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => router.push('/customers')}
            className="flex items-center gap-1.5 text-[13px] text-[#5a6675] hover:text-[#182230] transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Pelanggan
          </button>
        </div>
        <div className="rounded-[14px] border border-[#f5c3b8] bg-[#fff6f5] p-6 text-center">
          <p className="text-[15px] font-medium text-[#a52b22]">
            Pelanggan tidak ditemukan
          </p>
          <p className="mt-1 text-[13px] text-[#5a6675]">
            Data ini mungkin sudah dihapus atau tidak tersedia.
          </p>
          <button
            onClick={() => router.push('/customers')}
            className="mt-4 rounded-[10px] bg-[#0f6d5f] px-4 py-2 text-[13px] font-medium text-white hover:opacity-90 transition-opacity"
          >
            Kembali ke Daftar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4">
      {/* Breadcrumb / back */}
      <div className="mb-5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => router.push('/customers')}
          className="flex items-center gap-1.5 text-[13px] text-[#5a6675] hover:text-[#182230] transition-colors"
          aria-label="Kembali ke daftar pelanggan"
        >
          <ArrowLeft className="h-4 w-4" />
          Pelanggan
        </button>
        <span className="text-[13px] text-[#9aa3ad]">/</span>
        <span className="text-[13px] text-[#5a6675] truncate max-w-[140px]">
          {record?.name ?? id}
        </span>
        <span className="text-[13px] text-[#9aa3ad]">/</span>
        <span className="text-[13px] font-medium text-[#182230]">Ubah</span>
      </div>

      {/* Card */}
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-5 sm:p-6">
        <h1 className="mb-5 text-[17px] font-semibold text-[#182230]">
          Ubah Pelanggan
        </h1>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-5">
          {/* ── Code ──────────────────────────────────────────────────────── */}
          <div className="grid grid-cols-3 gap-5">
            <div className="flex flex-col gap-1.5 col-span-1">
              <label className="text-sm font-medium text-[#182230]">
                Kode Pelanggan
              </label>
              <input
                type="text"
                readOnly
                disabled
                value={record?.code ?? ''}
                className={`${inputCls} bg-[#f7f8fa] text-[#5a6675] cursor-default`}
                aria-label="Kode pelanggan (otomatis)"
              />
            </div>
          </div>

          <div className="grid min-[900px]:grid-cols-3 grid-cols-1 gap-5">
            {/* ── Name ──────────────────────────────────────────────────────── */}
            <div>
              <label htmlFor="up-name" className="text-sm font-medium text-[#182230]">
                Nama <span className="text-[#a52b22]">*</span>
              </label>
              <input
                id="up-name"
                type="text"
                placeholder="Nama lengkap pelanggan"
                {...register('name')}
                className={`${inputCls} ${errors.name ? errorInputCls : ''}`}
                autoComplete="off"
              />
              <FieldError>{errors.name?.message}</FieldError>
            </div>

            {/* ── Phone Number ──────────────────────────────────────────────── */}
            <div>
              <label htmlFor="up-phone" className="text-sm font-medium text-[#182230]">
                No. Handphone <span className="text-[#a52b22]">*</span>
              </label>
              <Controller
                name="phone"
                control={control}
                render={({ field }) => (
                  <PatternFormat
                    id="up-phone"
                    format="#### #### #####"
                    allowEmptyFormatting={false}
                    mask="_"
                    inputMode="numeric"
                    placeholder="08xx xxxx xxxxx"
                    value={field.value ?? ''}
                    onValueChange={values => {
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

            {/* ── Email ─────────────────────────────────────────────────────── */}
            <div>
              <label htmlFor="up-email" className="text-sm font-medium text-[#182230]">
                Email
              </label>
              <input
                id="up-email"
                type="email"
                placeholder="email@contoh.com (opsional)"
                {...register('email')}
                className={`${inputCls} ${errors.email ? errorInputCls : ''}`}
                autoComplete="email"
              />
              <FieldError>{errors.email?.message}</FieldError>
            </div>
          </div>

          {/* ── Address ───────────────────────────────────────────────────── */}
          <div className="grid grid-cols-3 gap-5">
            <div className="min-[900px]:col-span-2 col-span-3">
              <label htmlFor="up-address" className="text-sm font-medium text-[#182230]">
                Alamat
              </label>
              <textarea
                id="up-address"
                rows={3}
                placeholder="Alamat lengkap (opsional)"
                {...register('address')}
                className={`${inputCls} h-auto resize-none ${errors.address ? errorInputCls : ''}`}
              />
              <FieldError>{errors.address?.message}</FieldError>
            </div>
          </div>

          {/* ── Region ────────────────────────────────────────────────────── */}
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
            <FieldError>{errors.regencyId?.message}</FieldError>
            <FieldError>{errors.districtId?.message}</FieldError>
            <FieldError>{errors.villageId?.message}</FieldError>
          </div>

          {/* ── Customer Group ────────────────────────────────────────────── */}
          <div className="grid grid-cols-2 gap-5">
            <div>
              <div className="space-y-2">
                <label htmlFor="up-group" className="text-sm font-medium text-[#182230]">
                  Grup Pelanggan
                </label>
                <Controller
                  name="customerGroupId"
                  control={control}
                  render={({ field }) => (
                    <AsyncSearchableSelect<{
                      id: string;
                      code: string;
                      name: string;
                      discount: number;
                    }>
                      id="up-group"
                      endpoint="/api/customer-groups"
                      value={field.value || '__none__'}
                      onValueChange={(value) => {
                        const next = value === '__none__' ? '' : value;
                        field.onChange(next);
                        if (!next) {
                          setSelectedGroupDiscount(0);
                          setSelectedGroupOption(null);
                        }
                      }}
                      onSelectRow={(group) => {
                        setSelectedGroupDiscount(group.discount);
                        setSelectedGroupOption({
                          value: group.id,
                          label: `${group.code} — ${group.name}`,
                        });
                      }}
                      leadingOptions={[{ value: '__none__', label: '-- Pilih Grup Pelanggan --' }]}
                      selectedOption={selectedGroupOption}
                      mapOption={(group) => ({
                        value: group.id,
                        label: `${group.code} — ${group.name}`,
                      })}
                      disabled={isSubmitting}
                      searchPlaceholder="Cari grup pelanggan…"
                      emptyMessage="Grup pelanggan tidak ditemukan."
                      ariaLabel="Grup Pelanggan"
                      className={errors.customerGroupId ? 'border-[#f5c3b8]' : ''}
                    />
                  )}
                />
              </div>
              <FieldError>{errors.customerGroupId?.message}</FieldError>
            </div>

            {/* ── Discount Type (shown only when the group has a discount) ─── */}
            {groupHasDiscount && (
              <div>
                <div className="space-y-2">
                  <label htmlFor="up-discount" className="text-sm font-medium text-[#182230]">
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
                          id="up-discount"
                          aria-label="Tipe Potongan"
                          className={errors.discountType ? 'border-[#f5c3b8]' : ''}
                        >
                          <SelectValue placeholder="Pilih tipe potongan" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PER_ITEM">Pot. Grup Per Item</SelectItem>
                          <SelectItem value="PER_FAKTUR">Pot. Grup Per Faktur</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                <FieldError>{errors.discountType?.message}</FieldError>
              </div>
            )}
          </div>

          {/* ── Global error ──────────────────────────────────────────────── */}
          {submitError && (
            <div
              role="alert"
              className="rounded-[10px] border border-[#f5c3b8] bg-[#fff6f5] px-4 py-3 text-sm text-[#a52b22]"
            >
              {submitError}
            </div>
          )}

          {/* ── Actions ───────────────────────────────────────────────────── */}
          <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => router.push('/customers')}
              disabled={isSubmitting}
              className="w-full sm:w-auto"
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={isSubmitting}
              disabled={isSubmitting || recordNotFound}
              className="w-full sm:w-auto"
            >
              Simpan Perubahan
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
