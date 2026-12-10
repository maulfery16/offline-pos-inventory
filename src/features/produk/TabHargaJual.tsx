'use client';
import { Controller, Control, FieldErrors, UseFormWatch, useFieldArray } from 'react-hook-form';
import { NumericFormat } from 'react-number-format';
import { PriceTierTable } from './PriceTierTable';
import { cn } from '@/shared/utils';
import { PRICE_SCHEME_OPTIONS } from '@/shared/constants/priceScheme';
import type { ProductFormValues } from './schemas';

const PRICE_SCHEMES = PRICE_SCHEME_OPTIONS;

interface UnitOption {
  id: string;
  code: string;
  name: string | null;
  /** Faktor konversi ke satuan dasar (1 untuk satuan dasar) */
  factor: number;
}

interface CustomerGroupOption {
  id: string;
  name: string;
  priceLevel: number;
}

interface TabHargaJualProps {
  control: Control<ProductFormValues>;
  errors: FieldErrors<ProductFormValues>;
  watch: UseFormWatch<ProductFormValues>;
  units: UnitOption[];
  customerGroups: CustomerGroupOption[];
}

export function TabHargaJual({ control, errors, watch, units, customerGroups }: TabHargaJualProps) {
  const { fields, append, remove, replace } = useFieldArray({ control, name: 'priceTiers' });
  const priceScheme = watch('priceScheme');
  const basePrice = watch('basePrice');

  return (
    <div className="grid gap-5">
      {/* Skema Harga */}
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
                      // Skema berubah → harga tier lama tidak berlaku lagi.
                      // Dilakukan di handler (bukan effect) agar data hasil reset edit tidak terhapus.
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

      {/* Harga Jual Dasar */}
      <div className="grid gap-1.5">
        <label className="text-[12px] font-medium text-[#5a6675]">
          {priceScheme === 'SINGLE' ? 'Harga Jual' : 'Harga Jual Dasar (Fallback)'}{' '}
          <span className="text-[#a52b22]">*</span>
        </label>
        <Controller
          control={control}
          name="basePrice"
          render={({ field: f, fieldState: fs }) => (
            <NumericFormat
              value={f.value || ''}
              onValueChange={(v) => f.onChange(v.floatValue ?? 0)}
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
            Digunakan sebagai harga fallback jika tidak ada tier yang cocok
          </p>
        )}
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
            customerGroups={customerGroups}
          />
        ))}
    </div>
  );
}
