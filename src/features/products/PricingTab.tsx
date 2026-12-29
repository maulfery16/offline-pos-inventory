'use client';
import { Controller, Control, FieldErrors, UseFormWatch, UseFormSetValue, useFieldArray } from 'react-hook-form';
import { NumericFormat } from 'react-number-format';
import { PriceTierTable } from './PriceTierTable';
import { cn, formatIDR, marginFromSellingPrice, sellingPriceFromMargin } from '@/shared/utils';
import { PRICE_SCHEME_OPTIONS } from '@/shared/constants/priceScheme';
import type { SearchableSelectOption } from '@/shared/components/ui/select';
import type { ProductFormValues } from './schemas';

const PRICE_SCHEMES = PRICE_SCHEME_OPTIONS;

interface UnitOption {
  id: string;
  code: string;
  name: string | null;
  /** Conversion factor to the base unit (1 for the base unit) */
  factor: number;
}

interface PricingTabProps {
  control: Control<ProductFormValues>;
  errors: FieldErrors<ProductFormValues>;
  watch: UseFormWatch<ProductFormValues>;
  setValue: UseFormSetValue<ProductFormValues>;
  units: UnitOption[];
  selectedGroupOptions?: Record<string, SearchableSelectOption>;
  onUnitSelected?: (_unit: UnitOption) => void;
}

/**
 * Renders the product pricing scheme, base price, margin, and tier fields.
 */
export function PricingTab({ control, errors, watch, setValue, units, selectedGroupOptions = {}, onUnitSelected }: PricingTabProps) {
  const { fields, append, remove, replace } = useFieldArray({ control, name: 'priceTiers' });
  const priceScheme = watch('priceScheme');
  const basePrice = watch('basePrice');
  const baseCost = Number(watch('baseCost')) || 0;

  return (
    <div className="grid gap-5">
      {/* Price Scheme */}
      <div className="grid gap-2">
        <label className="text-[12px] font-medium text-[#5a6675]">
          Skema Harga <span className="text-[#a52b22]">*</span>
        </label>
        <Controller
          control={control}
          name="priceScheme"
          render={({ field: f }) => (
            <div className="grid grid-cols-2 gap-2">
              {PRICE_SCHEMES.map((opt) => (
                <label
                  key={opt.value}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-[10px] border px-3 py-2.5 text-[13px] transition-colors',
                    f.value === opt.value
                      ? 'border-[#0f6d5f] bg-[#e2f2ee] text-[#0f6d5f] font-medium'
                      : 'border-[#e2e6ec] bg-white text-[#5a6675] hover:border-[#0f6d5f]/50',
                  )}
                >
                  <input
                    type="radio"
                    value={opt.value}
                    checked={f.value === opt.value}
                    onChange={() => {
                      if (opt.value === f.value) return;
                      // Scheme changed → old price tiers no longer apply.
                      // Handled in the handler (not an effect) so edit-reset data is not cleared.
                      f.onChange(opt.value);
                      replace([]);
                    }}
                    className="sr-only"
                  />
                  <span
                    className={cn(
                      'h-3.5 w-3.5 rounded-full border-2 flex-none',
                      f.value === opt.value ? 'border-[#0f6d5f] bg-[#0f6d5f]' : 'border-[#c0c8d4]',
                    )}
                  />
                  {opt.label}
                </label>
              ))}
            </div>
          )}
        />
        {errors.priceScheme && (
          <p className="text-[11px] text-[#a52b22]">{errors.priceScheme.message}</p>
        )}
      </div>

      {/* Base Selling Price + Margin */}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <label className="text-[12px] font-medium text-[#5a6675]">
            {priceScheme === 'SINGLE' ? 'Harga Jual' : 'Harga Jual Dasar'}{' '}
            <span className="text-[#a52b22]">*</span>
          </label>
          <Controller
            control={control}
            name="basePrice"
            render={({ field: f, fieldState: fs }) => (
              <NumericFormat
                value={f.value || ''}
                onValueChange={(v, sourceInfo) => {
                  // Ignore prop-sync callbacks from NumericFormat to avoid cross-field feedback loops.
                  if (!sourceInfo.event) return;
                  const price = v.floatValue;
                  if (price === undefined || price <= 0) {
                    f.onChange(0);
                    return;
                  }
                  f.onChange(price);
                  if (baseCost > 0) {
                    setValue('margin', marginFromSellingPrice(price, baseCost), {
                      shouldValidate: false,
                    });
                  }
                }}
                thousandSeparator="."
                decimalSeparator=","
                prefix="Rp "
                allowNegative={false}
                className={cn(
                  'h-10 w-full rounded-[10px] border border-[#e2e6ec] bg-white px-3 text-[13px] tabular-nums text-[#182230]',
                  'focus:border-[#0f6d5f] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20',
                  fs.error && 'border-[#a52b22]',
                )}
              />
            )}
          />
          {errors.basePrice && (
            <p className="text-[11px] text-[#a52b22]">{errors.basePrice.message}</p>
          )}
          {priceScheme !== 'SINGLE' && (
            <p className="text-[11px] text-[#8a94a3]">
              Dipakai jika tidak ada harga khusus yang cocok.
            </p>
          )}
        </div>

        <div className="grid gap-1.5">
          <label htmlFor="produk-margin" className="text-[12px] font-medium text-[#5a6675]">
            Margin (%)
          </label>
          <Controller
            control={control}
            name="margin"
            render={({ field: f, fieldState: fs }) => (
              <NumericFormat
                id="produk-margin"
                value={f.value ?? ''}
                onValueChange={(v, sourceInfo) => {
                  // Ignore prop-sync callbacks from NumericFormat to avoid cross-field feedback loops.
                  if (!sourceInfo.event) return;
                  const marginValue = v.floatValue;
                  if (marginValue === undefined) {
                    f.onChange(0);
                    return;
                  }
                  f.onChange(marginValue);
                  if (baseCost > 0) {
                    setValue('basePrice', sellingPriceFromMargin(baseCost, marginValue), {
                      shouldValidate: false,
                    });
                  }
                }}
                suffix="%"
                decimalScale={2}
                decimalSeparator=","
                allowNegative={false}
                className={cn(
                  'h-10 w-full rounded-[10px] border border-[#e2e6ec] bg-white px-3 text-[13px] tabular-nums text-[#182230]',
                  'focus:border-[#0f6d5f] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20',
                  fs.error && 'border-[#a52b22]',
                )}
              />
            )}
          />
          {errors.margin && (
            <p className="text-[11px] text-[#a52b22]">{errors.margin.message}</p>
          )}
          <p className="text-[11px] text-[#8a94a3]">
            {baseCost > 0
              ? `Dihitung dari HPP ${formatIDR(baseCost)} per satuan dasar (tab Satuan).`
              : 'Isi HPP di tab Satuan agar harga jual bisa dihitung dari margin.'}
          </p>
        </div>
      </div>

      <Controller
        control={control}
        name="autoUpdatePrice"
        render={({ field: f }) => (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-[10px] border border-[#e2e6ec] bg-white p-3">
            <input
              type="checkbox"
              checked={Boolean(f.value)}
              onChange={(e) => f.onChange(e.target.checked)}
              className="mt-0.5 h-4 w-4 flex-none accent-[#0f6d5f]"
            />
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-[#182230]">
                Perbarui harga jual otomatis saat HPP berubah
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-[#5a6675]">
                Setiap penerimaan barang yang menyimpan HPP baru akan menghitung ulang{' '}
                {priceScheme === 'SINGLE' ? 'harga jual' : 'harga jual dasar (fallback)'}{' '}
                dari margin di atas. Harga per satuan, jumlah, atau level tidak diubah.
              </span>
            </span>
          </label>
        )}
      />

      <div className="grid max-w-[280px] gap-1.5">
        <label htmlFor="produk-quick-order" className="text-[12px] font-medium text-[#5a6675]">
          Urutan Produk Cepat POS (cabang ini)
        </label>
        <Controller
          control={control}
          name="quickOrder"
          render={({ field: f, fieldState: fs }) => (
            <input
              id="produk-quick-order"
              type="number"
              min={1}
              max={9999}
              step={1}
              inputMode="numeric"
              placeholder="Kosongkan jika tidak tampil"
              value={f.value ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim();
                f.onChange(raw === '' ? null : Number(raw));
              }}
              onBlur={f.onBlur}
              className={cn(
                'h-10 w-full rounded-[10px] border border-[#e2e6ec] bg-white px-3 text-[13px] tabular-nums text-[#182230]',
                'focus:border-[#0f6d5f] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20',
                fs.error && 'border-[#a52b22]',
              )}
            />
          )}
        />
        {errors.quickOrder && (
          <p className="text-[11px] text-[#a52b22]">{errors.quickOrder.message}</p>
        )}
        <p className="text-[11px] text-[#8a94a3]">
          Angka 1 tampil paling depan di grid Produk cepat POS cabang aktif. Nomor yang sudah
          dipakai akan bergeser otomatis saat nomor baru disimpan. Kosongkan agar produk tidak
          tampil di Produk cepat.
        </p>
      </div>

      {/* Price Tier Table */}
      {priceScheme !== 'SINGLE' &&
        (units.length === 0 ? (
          <p className="rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] px-4 py-3 text-[12px] text-[#5a6675]">
            Pilih Satuan Dasar di tab Satuan terlebih dahulu sebelum mengatur harga per satuan.
          </p>
        ) : (
          <PriceTierTable
            fields={fields}
            append={append}
            remove={remove}
            control={control}
            errors={errors}
            priceScheme={priceScheme}
            units={units}
            basePrice={Number(basePrice) || 0}
            selectedGroupOptions={selectedGroupOptions}
            onUnitSelected={onUnitSelected}
          />
        ))}
    </div>
  );
}
