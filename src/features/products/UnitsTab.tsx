'use client';
import { useState, useRef } from 'react';
import {
  Controller,
  Control,
  FieldErrors,
  UseFormWatch,
  UseFormSetValue,
  UseFormClearErrors,
  useFieldArray,
} from 'react-hook-form';
import { NumericFormat } from 'react-number-format';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/shared/components/ui/dialog';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';
import type { SearchableSelectOption } from '@/shared/components/ui/select';
import { ConversionTable } from './ConversionTable';
import { QuickAddOption } from './QuickAddOption';
import { cn } from '@/shared/utils';
import type { ProductFormValues } from './schemas';

interface UnitOption {
  id: string;
  code: string;
  name: string | null;
}

interface UnitsTabProps {
  control: Control<ProductFormValues>;
  errors: FieldErrors<ProductFormValues>;
  watch: UseFormWatch<ProductFormValues>;
  setValue: UseFormSetValue<ProductFormValues>;
  clearErrors: UseFormClearErrors<ProductFormValues>;
  units: UnitOption[];
  /** New unit from the quick-add dialog — add it to parent state. */
  onUnitCreated: (_unit: UnitOption) => void;
  /** Unit selected from the async dropdown — store its metadata. */
  onUnitSelected: (_unit: UnitOption) => void;
}

/**
 * Renders the product base-unit and conversion fields with change confirmation and quick-add.
 */
export function UnitsTab({
  control,
  errors,
  watch,
  setValue,
  clearErrors,
  units,
  onUnitCreated,
  onUnitSelected,
}: UnitsTabProps) {
  const { fields, append, remove } = useFieldArray({ control, name: 'conversions' });
  const [showConfirm, setShowConfirm] = useState(false);
  const [extraUnits, setExtraUnits] = useState<SearchableSelectOption[]>([]);
  const pendingUnitId = useRef<string>('');
  const baseUnitId = watch('baseUnitId');
  const baseCost = Number(watch('baseCost')) || 0;
  const baseUnit = units.find((u) => u.id === baseUnitId);

  const handleBaseUnitChange = (newValue: string) => {
    if (fields.length > 0 && newValue !== baseUnitId) {
      pendingUnitId.current = newValue;
      setShowConfirm(true);
    } else {
      // Revalidate this field so its error clears as soon as a value is picked
      setValue('baseUnitId', newValue, { shouldValidate: true });
    }
  };

  const confirmChange = () => {
    for (let i = fields.length - 1; i >= 0; i--) remove(i);
    // Conversion row removed → clear stale array-level errors
    clearErrors('conversions');
    setValue('baseUnitId', pendingUnitId.current, { shouldValidate: true });
    setShowConfirm(false);
  };

  return (
    <div className="grid gap-5">
      {/* Base Unit */}
      <div className="grid gap-1.5">
        <label className="text-[12px] font-medium text-[#5a6675]">
          Satuan Dasar <span className="text-[#a52b22]">*</span>
        </label>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <AsyncSearchableSelect<UnitOption>
              endpoint="/api/units"
              value={baseUnitId || '__none__'}
              onValueChange={(value) => handleBaseUnitChange(value === '__none__' ? '' : value)}
              onSelectRow={onUnitSelected}
              leadingOptions={[{ value: '__none__', label: '-- Pilih Satuan Dasar --' }]}
              selectedOption={
                baseUnit
                  ? {
                      value: baseUnit.id,
                      label: `${baseUnit.code}${baseUnit.name ? ` (${baseUnit.name})` : ''}`,
                    }
                  : null
              }
              extraOptions={extraUnits}
              mapOption={(u) => ({
                value: u.id,
                label: `${u.code}${u.name ? ` (${u.name})` : ''}`,
              })}
              placeholder="-- Pilih Satuan Dasar --"
              searchPlaceholder="Cari satuan…"
              emptyMessage="Satuan tidak ditemukan."
              className={cn(errors.baseUnitId && 'border-[#a52b22]')}
              ariaLabel="Satuan Dasar"
            />
          </div>
          <QuickAddOption
            kind="unit"
            onCreated={(option) => {
              const unit = { id: option.id, code: option.code ?? '', name: option.name };
              setExtraUnits((prev) =>
                prev.some((u) => u.value === unit.id)
                  ? prev
                  : [
                      ...prev,
                      {
                        value: unit.id,
                        label: `${unit.code}${unit.name ? ` (${unit.name})` : ''}`,
                      },
                    ],
              );
              onUnitCreated(unit);
              handleBaseUnitChange(unit.id);
            }}
          />
        </div>
        {errors.baseUnitId && (
          <p className="text-[11px] text-[#a52b22]">{errors.baseUnitId.message}</p>
        )}
      </div>

      {/* Cost */}
      <div className="grid gap-1.5">
        <label className="text-[12px] font-medium text-[#5a6675]">
          Harga Pokok <span className="text-[#a52b22]">*</span>
        </label>
        <Controller
          control={control}
          name="baseCost"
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
        {errors.baseCost && <p className="text-[11px] text-[#a52b22]">{errors.baseCost.message}</p>}
      </div>

      {/* Base Unit Barcode */}
      <div className="grid gap-1.5">
        <label className="text-[12px] font-medium text-[#5a6675]">Barcode</label>
        <Controller
          control={control}
          name="baseBarcode"
          render={({ field: f, fieldState: fs }) => (
            <input
              type="text"
              maxLength={64}
              value={f.value ?? ''}
              onChange={(e) => f.onChange(e.target.value || null)}
              placeholder="Scan atau ketik barcode (opsional)"
              aria-invalid={Boolean(fs.error)}
              className={cn(
                'h-10 w-full rounded-[10px] border border-[#e2e6ec] bg-white px-3 text-[13px] font-mono text-[#182230] focus:border-[#0f6d5f] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20',
                fs.error && 'border-[#a52b22]',
              )}
            />
          )}
        />
        {errors.baseBarcode && (
          <p className="text-[11px] text-[#a52b22]">{errors.baseBarcode.message}</p>
        )}
      </div>

      {/* Conversion Table */}
      <ConversionTable
        fields={fields}
        append={append}
        remove={remove}
        control={control}
        errors={errors}
        setValue={setValue}
        baseUnitId={baseUnitId}
        baseCost={baseCost}
        units={units}
        onUnitSelected={onUnitSelected}
      />

      {/* Confirmation Dialog */}
      <Dialog
        open={showConfirm}
        onOpenChange={(open) => {
          if (!open) setShowConfirm(false);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-[15px] font-semibold text-[#182230]">
              Ubah Satuan Dasar?
            </DialogTitle>
          </DialogHeader>
          <p className="text-[13px] text-[#5a6675]">
            Mengubah satuan dasar akan menghapus semua konversi satuan yang telah diisi. Lanjutkan?
          </p>
          <DialogFooter className="pt-2">
            <button
              type="button"
              onClick={() => setShowConfirm(false)}
              className="rounded-[10px] border border-[#e2e6ec] px-4 py-2 text-[13px] text-[#5a6675] hover:border-[#182230] transition-colors"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={confirmChange}
              className="rounded-[10px] bg-[#0f6d5f] px-4 py-2 text-[13px] font-medium text-white hover:opacity-90 transition-opacity"
            >
              Lanjutkan
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
