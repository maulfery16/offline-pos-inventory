'use client';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@/shared/utils/zodResolver';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/shared/components/ui/tabs';
import { apiFetch } from '@/core/auth/client';
import { productFormSchema, type ProductFormValues } from './schemas';
import { GeneralTab } from './GeneralTab';
import { UnitsTab } from './UnitsTab';
import { PricingTab } from './PricingTab';
import type { SearchableSelectOption } from '@/shared/components/ui/select';

interface UnitOption {
  id: string;
  code: string;
  name: string | null;
}

interface ProductFormProps {
  mode: 'create' | 'edit';
  productId?: string;
}

// Fields per tab — used for error badges and jumping to the first invalid tab
const TAB_FIELDS: Array<{ value: string; label: string; fields: (keyof ProductFormValues)[] }> = [
  {
    value: 'general',
    label: 'Data Umum',
    fields: ['itemType', 'trackExpiry', 'sku', 'name', 'categoryId', 'brandId', 'rack', 'reorderPoint', 'note'],
  },
  {
    value: 'units',
    label: 'Satuan',
    fields: ['baseUnitId', 'baseCost', 'baseBarcode', 'conversions'],
  },
  { value: 'pricing', label: 'Harga Jual', fields: ['priceScheme', 'basePrice', 'margin', 'autoUpdatePrice', 'quickOrder', 'priceTiers'] },
];

const DEFAULT_VALUES: ProductFormValues = {
  itemType: 'INV',
  trackExpiry: false,
  sku: '',
  name: '',
  categoryId: null,
  brandId: null,
  rack: null,
  reorderPoint: 0,
  note: null,
  baseUnitId: '',
  baseCost: 0,
  baseBarcode: null,
  conversions: [],
  priceScheme: 'SINGLE',
  basePrice: 0,
  margin: 0,
  autoUpdatePrice: false,
  quickOrder: null,
  priceTiers: [],
};

/**
 * Renders the product create/edit form with tab validation, reference loading, and REST submission.
 */
export function ProductForm({ mode, productId }: ProductFormProps) {
  const router = useRouter();
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [selectedCategoryOption, setSelectedCategoryOption] =
    useState<SearchableSelectOption | null>(null);
  const [selectedBrandOption, setSelectedBrandOption] =
    useState<SearchableSelectOption | null>(null);
  const [selectedGroupOptions, setSelectedGroupOptions] = useState<
    Record<string, SearchableSelectOption>
  >({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(mode === 'edit');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [tab, setTab] = useState('general');

  const tabHasError = (fields: (keyof ProductFormValues)[]) =>
    fields.some((k) => Boolean(errors[k]));

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    setError,
    clearErrors,
    reset,
    formState: { errors },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: DEFAULT_VALUES,
  });

  // Units this product can sell = base unit + conversion units (Units tab)
  const watchedBaseUnitId = useWatch({ control, name: 'baseUnitId' });
  const watchedConversions = useWatch({ control, name: 'conversions' });
  const productUnits = useMemo(() => {
    const base = units.find((u) => u.id === watchedBaseUnitId);
    return [
      ...(base ? [{ ...base, factor: 1 }] : []),
      ...(watchedConversions ?? []).flatMap((c) => {
        const unit = units.find((u) => u.id === c.unitId);
        return unit ? [{ ...unit, factor: c.conversionFactor || 1 }] : [];
      }),
    ];
  }, [units, watchedBaseUnitId, watchedConversions]);

  const handleUnitCreated = (unit: UnitOption) => {
    setUnits((prev) =>
      prev.some((u) => u.id === unit.id)
        ? prev
        : [...prev, unit].sort((a, b) => a.code.localeCompare(b.code)),
    );
  };

  // If edit mode, fetch existing product
  useEffect(() => {
    if (mode !== 'edit' || !productId) return;
    const load = async () => {
      setIsLoading(true);
      try {
        const res = await apiFetch(`/api/products/${productId}`);
        if (!res.ok) throw new Error('Produk tidak ditemukan');
        const p = (await res.json()) as {
          itemType?: string;
          trackExpiry?: boolean;
          sku?: string;
          name?: string;
          categoryId?: string | null;
          brandId?: string | null;
          rack?: string | null;
          note?: string | null;
          baseUnitId?: string | null;
          baseCost?: number;
          baseBarcode?: string | null;
          unitConversions?: Array<{
            unitId: string;
            conversionFactor: number;
            barcode: string | null;
            unitCost: number;
            unit?: { id: string; code: string; name: string | null } | null;
          }>;
          baseUnit?: { id: string; code: string; name: string | null } | null;
          priceScheme?: string;
          basePrice?: number;
          margin?: number | string;
          autoUpdatePrice?: boolean;
          quickOrder?: number | null;
          priceTiers?: Array<{
            unitId: string;
            qtyFrom: number | null;
            qtyTo: number | null;
            customerGroupId: string | null;
            customerGroup?: {
              id: string;
              name: string;
              priceLevel: number;
            } | null;
            price: number;
          }>;
          categoryRef?: { id: string; name: string } | null;
          brandRef?: { id: string; name: string } | null;
        };
        reset({
          itemType: (p.itemType ?? 'INV') as ProductFormValues['itemType'],
          trackExpiry: Boolean(p.trackExpiry),
          sku: p.sku ?? '',
          name: p.name ?? '',
          categoryId: p.categoryId ?? null,
          brandId: p.brandId ?? null,
          rack: p.rack ?? null,
          note: p.note ?? null,
          baseUnitId: p.baseUnitId ?? '',
          baseCost: Number(p.baseCost ?? 0),
          baseBarcode: p.baseBarcode ?? null,
          conversions: (p.unitConversions ?? []).map((c) => ({
            unitId: c.unitId,
            conversionFactor: c.conversionFactor,
            barcode: c.barcode ?? null,
            unitCost: Number(c.unitCost),
          })),
          priceScheme: (p.priceScheme ?? 'SINGLE') as ProductFormValues['priceScheme'],
          basePrice: Number(p.basePrice ?? 0),
          reorderPoint: Number((p as { reorderPoint?: number }).reorderPoint ?? 0),
          margin: Number(p.margin ?? 0),
          autoUpdatePrice: Boolean(p.autoUpdatePrice ?? false),
          quickOrder: p.quickOrder ?? null,
          // SINGLE has no price rows — do not carry over old hidden rows
          priceTiers:
            (p.priceScheme ?? 'SINGLE') === 'SINGLE'
              ? []
              : (p.priceTiers ?? []).map((t) => ({
                  unitId: t.unitId,
                  qtyFrom: t.qtyFrom ?? null,
                  qtyTo: t.qtyTo ?? null,
                  customerGroupId: t.customerGroupId ?? null,
                  price: Number(t.price),
                })),
        });
        const knownUnits = new Map<string, UnitOption>();
        if (p.baseUnit) knownUnits.set(p.baseUnit.id, p.baseUnit);
        for (const conversion of p.unitConversions ?? []) {
          if (conversion.unit) knownUnits.set(conversion.unit.id, conversion.unit);
        }
        if (knownUnits.size > 0) setUnits(Array.from(knownUnits.values()));
        setSelectedCategoryOption(
          p.categoryRef ? { value: p.categoryRef.id, label: p.categoryRef.name } : null,
        );
        setSelectedBrandOption(
          p.brandRef ? { value: p.brandRef.id, label: p.brandRef.name } : null,
        );
        const groupMap: Record<string, SearchableSelectOption> = {};
        for (const tier of p.priceTiers ?? []) {
          if (!tier.customerGroup) continue;
          groupMap[tier.customerGroup.id] = {
            value: tier.customerGroup.id,
            label: `Level ${tier.customerGroup.priceLevel} — ${tier.customerGroup.name}`,
          };
        }
        setSelectedGroupOptions(groupMap);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Gagal memuat data produk');
      } finally {
        setIsLoading(false);
      }
    };
    void load();
  }, [mode, productId, reset]);

  const onSubmit = handleSubmit(
    async (data) => {
      setIsSubmitting(true);
      try {
        const res =
          mode === 'create'
            ? await apiFetch('/api/products', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
              })
            : await apiFetch(`/api/products/${productId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
              });

        if (res.status === 409) {
          const err = (await res.json()) as { field?: string; code?: string; error?: string };
          if (err.field === 'sku') {
            setError('sku', { message: err.error ?? 'Kode item sudah digunakan' });
          } else if (err.field === 'barcode') {
            setError('baseBarcode', { message: 'Barcode sudah digunakan' });
          } else {
            toast.error('Terjadi konflik data');
          }
          return;
        }
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          toast.error(err.error ?? 'Gagal menyimpan produk');
          return;
        }
        toast.success(
          mode === 'create' ? 'Produk berhasil ditambahkan' : 'Produk berhasil diperbarui',
        );
        router.push('/products');
      } catch {
        toast.error('Terjadi kesalahan jaringan');
      } finally {
        setIsSubmitting(false);
      }
    },
    (errs) => {
      // Error in a hidden tab — move the user to the first invalid tab
      const firstInvalid = TAB_FIELDS.find((t) => t.fields.some((k) => Boolean(errs[k])));
      if (firstInvalid) setTab(firstInvalid.value);
    },
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20 text-[#5a6675]">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Memuat data produk…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-8 text-center">
        <p className="text-[13px] text-[#a52b22]">{loadError}</p>
        <button
          onClick={() => router.push('/products')}
          className="mt-4 text-[13px] text-[#0f6d5f] hover:underline"
        >
          Kembali ke daftar produk
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)}>
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white">
        <div className="border-b border-[#e2e6ec] px-6 py-4">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              {TAB_FIELDS.map((t) => (
                <TabsTrigger key={t.value} value={t.value} className="gap-1.5">
                  {t.label}
                  {tabHasError(t.fields) && (
                    <>
                      <span className="h-1.5 w-1.5 rounded-full bg-[#a52b22]" />
                      <span className="sr-only">(ada kesalahan)</span>
                    </>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="general" className="pt-6">
              <GeneralTab
                control={control}
                errors={errors}
                selectedCategoryOption={selectedCategoryOption}
                selectedBrandOption={selectedBrandOption}
              />
            </TabsContent>
            <TabsContent value="units" className="pt-6">
              <UnitsTab
                control={control}
                errors={errors}
                watch={watch}
                setValue={setValue}
                clearErrors={clearErrors}
                units={units}
                onUnitCreated={handleUnitCreated}
                onUnitSelected={handleUnitCreated}
              />
            </TabsContent>
            <TabsContent value="pricing" className="pt-6">
              <PricingTab
                control={control}
                errors={errors}
                watch={watch}
                setValue={setValue}
                units={productUnits}
                selectedGroupOptions={selectedGroupOptions}
                onUnitSelected={handleUnitCreated}
              />
            </TabsContent>
          </Tabs>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4">
          <button
            type="button"
            onClick={() => router.push('/products')}
            disabled={isSubmitting}
            className="rounded-[10px] border border-[#e2e6ec] px-5 py-2 text-[13px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex items-center gap-1.5 rounded-[10px] bg-[#0f6d5f] px-5 py-2 text-[13px] font-medium text-white hover:opacity-90 transition-opacity disabled:opacity-60"
          >
            {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {mode === 'create' ? 'Tambah Produk' : 'Simpan Perubahan'}
          </button>
        </div>
      </div>
    </form>
  );
}
