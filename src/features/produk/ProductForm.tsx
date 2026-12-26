'use client';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/shared/components/ui/tabs';
import { apiFetch } from '@/core/auth/client';
import { productFormSchema, type ProductFormValues } from './schemas';
import { TabDataUmum } from './TabDataUmum';
import { TabSatuan } from './TabSatuan';
import { TabHargaJual } from './TabHargaJual';
import type { CreatedOption, OptionKind } from './QuickAddOption';

interface UnitOption {
  id: string;
  code: string;
  name: string | null;
}
interface CategoryOption {
  id: string;
  name: string;
}
interface BrandOption {
  id: string;
  name: string;
}
interface CustomerGroupOption {
  id: string;
  name: string;
  priceLevel: number;
}

interface ProductFormProps {
  mode: 'create' | 'edit';
  productId?: string;
}

// Field per tab — dipakai untuk badge error dan lompat ke tab pertama yang salah
const TAB_FIELDS: Array<{ value: string; label: string; fields: (keyof ProductFormValues)[] }> = [
  {
    value: 'data-umum',
    label: 'Data Umum',
    fields: ['itemType', 'trackExpiry', 'sku', 'name', 'categoryId', 'brandId', 'rack', 'reorderPoint', 'note'],
  },
  {
    value: 'satuan',
    label: 'Satuan',
    fields: ['baseUnitId', 'baseCost', 'baseBarcode', 'conversions'],
  },
  { value: 'harga-jual', label: 'Harga Jual', fields: ['priceScheme', 'basePrice', 'margin', 'autoUpdatePrice', 'priceTiers'] },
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
  priceTiers: [],
};

export function ProductForm({ mode, productId }: ProductFormProps) {
  const router = useRouter();
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [brands, setBrands] = useState<BrandOption[]>([]);
  const [customerGroups, setCustomerGroups] = useState<CustomerGroupOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(mode === 'edit');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [tab, setTab] = useState('data-umum');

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

  // Satuan yang bisa dijual produk ini = satuan dasar + satuan konversi (tab Satuan)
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

  // Fetch master data for dropdowns
  useEffect(() => {
    const load = async () => {
      try {
        const [uRes, cRes, bRes, cgRes] = await Promise.all([
          apiFetch('/api/units?limit=200'),
          apiFetch('/api/categories?limit=200'),
          apiFetch('/api/brands?limit=200'),
          apiFetch('/api/customer-groups?limit=200'),
        ]);
        const [u, c, b, cg] = (await Promise.all([
          uRes.json(),
          cRes.json(),
          bRes.json(),
          cgRes.json(),
        ])) as [
          { data: UnitOption[] },
          { data: CategoryOption[] },
          { data: BrandOption[] },
          { data: CustomerGroupOption[] },
        ];
        setUnits(u.data ?? []);
        setCategories(c.data ?? []);
        setBrands(b.data ?? []);
        setCustomerGroups(cg.data ?? []);
      } catch {
        // non-fatal, dropdowns just won't have options
      }
    };
    void load();
  }, []);

  // Opsi baru dari dialog tambah cepat — masukkan ke state agar dropdown terbaru
  const handleOptionCreated = (kind: OptionKind, option: CreatedOption) => {
    const created = { id: option.id, name: option.name ?? option.code ?? '' };
    const appendSorted = (prev: Array<{ id: string; name: string }>) =>
      prev.some((o) => o.id === option.id)
        ? prev
        : [...prev, created].sort((a, b) => a.name.localeCompare(b.name));
    if (kind === 'category') setCategories(appendSorted);
    else setBrands(appendSorted);
  };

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
          }>;
          priceScheme?: string;
          basePrice?: number;
          margin?: number | string;
          autoUpdatePrice?: boolean;
          priceTiers?: Array<{
            unitId: string;
            qtyFrom: number | null;
            qtyTo: number | null;
            customerGroupId: string | null;
            price: number;
          }>;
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
          // SINGLE tidak memakai baris harga — jangan bawa baris lama yang tak terlihat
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
        router.push('/produk');
      } catch {
        toast.error('Terjadi kesalahan jaringan');
      } finally {
        setIsSubmitting(false);
      }
    },
    (errs) => {
      // Error di tab yang sedang tidak terlihat — pindahkan user ke tab pertama yang salah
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
          onClick={() => router.push('/produk')}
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
            <TabsContent value="data-umum" className="pt-6">
              <TabDataUmum
                control={control}
                errors={errors}
                categories={categories}
                brands={brands}
                onOptionCreated={handleOptionCreated}
              />
            </TabsContent>
            <TabsContent value="satuan" className="pt-6">
              <TabSatuan
                control={control}
                errors={errors}
                watch={watch}
                setValue={setValue}
                clearErrors={clearErrors}
                units={units}
                onUnitCreated={handleUnitCreated}
              />
            </TabsContent>
            <TabsContent value="harga-jual" className="pt-6">
              <TabHargaJual
                control={control}
                errors={errors}
                watch={watch}
                setValue={setValue}
                units={productUnits}
                customerGroups={customerGroups}
              />
            </TabsContent>
          </Tabs>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4">
          <button
            type="button"
            onClick={() => router.push('/produk')}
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
