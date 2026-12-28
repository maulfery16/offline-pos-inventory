'use client';
import {
  Controller,
  Control,
  FieldArrayWithId,
  FieldErrors,
  UseFieldArrayAppend,
  UseFieldArrayRemove,
  UseFormSetValue,
  useWatch,
} from 'react-hook-form';
import { NumericFormat } from 'react-number-format';
import { Trash2, PlusCircle } from 'lucide-react';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';
import { cn } from '@/shared/utils';
import type { ProductFormValues } from './schemas';

interface UnitOption {
  id: string;
  code: string;
  name: string | null;
}

interface ConversionTableProps {
  fields: FieldArrayWithId<ProductFormValues, 'conversions'>[];
  append: UseFieldArrayAppend<ProductFormValues, 'conversions'>;
  remove: UseFieldArrayRemove;
  control: Control<ProductFormValues>;
  errors: FieldErrors<ProductFormValues>;
  setValue: UseFormSetValue<ProductFormValues>;
  baseUnitId: string | undefined;
  baseCost: number;
  units: UnitOption[];
  onUnitSelected?: (_unit: UnitOption) => void;
}

const SAME_AS_BASE_MESSAGE = 'Satuan tidak boleh sama dengan satuan dasar';

/**
 * Renders editable unit-conversion rows for the product form.
 */
export function ConversionTable({
  fields,
  append,
  remove,
  control,
  errors,
  setValue,
  baseUnitId,
  baseCost,
  units,
  onUnitSelected,
}: ConversionTableProps) {
  const conversions = useWatch({ control, name: 'conversions' }) ?? [];
  const baseUnitCode = units.find((u) => u.id === baseUnitId)?.code;

  return (
    <div className="rounded-[10px] border border-[#e2e6ec] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 bg-[#f7f8fa] border-b border-[#e2e6ec]">
        <span className="text-[12px] font-medium text-[#5a6675]">Satuan Konversi</span>
        <button
          type="button"
          onClick={() =>
            append({ unitId: '', conversionFactor: 2, barcode: null, unitCost: baseCost * 2 })
          }
          className="flex items-center gap-1 text-[12px] font-medium text-[#0f6d5f] hover:opacity-80 transition-opacity"
        >
          <PlusCircle className="h-3.5 w-3.5" /> Tambah Satuan
        </button>
      </div>

      {fields.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-[#8a94a3]">Belum ada satuan konversi.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-[#e2e6ec] bg-[#f7f8fa]">
                {['Satuan', 'Konversi ke Dasar', 'Barcode', 'Harga Pokok', ''].map((h, i) => (
                  <th
                    key={i}
                    className={cn(
                      'px-3 py-2 text-left font-medium text-[#5a6675] text-[11px]',
                      i === 4 && 'w-10',
                    )}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e2e6ec]">
              {fields.map((field, index) => (
                <Controller
                  key={field.id}
                  control={control}
                  name={`conversions.${index}.unitId`}
                  render={({ field: uf }) => {
                    const isSameAsBase = uf.value !== '' && uf.value === baseUnitId;
                    const rowErr = errors.conversions?.[index];
                    const rowUnitCode = units.find((u) => u.id === uf.value)?.code;
                    const rowUnit = units.find((u) => u.id === uf.value);
                    const usedUnitIds = conversions
                      .filter((_, i) => i !== index)
                      .map((c) => c?.unitId)
                      .filter((id): id is string => Boolean(id));
                    const messages = [
                      rowErr?.unitId?.message,
                      rowErr?.conversionFactor?.message,
                      rowErr?.barcode?.message,
                      rowErr?.unitCost?.message,
                    ].filter((m): m is string => Boolean(m));
                    if (isSameAsBase && !messages.includes(SAME_AS_BASE_MESSAGE)) {
                      messages.push(SAME_AS_BASE_MESSAGE);
                    }
                    return (
                      <>
                        <tr
                          className={cn(
                            'bg-white hover:bg-[#fafbfc]',
                            isSameAsBase && 'bg-[#fff5f5]',
                          )}
                        >
                          <td className="px-3 py-2 align-top">
                            <AsyncSearchableSelect<UnitOption>
                              endpoint="/api/units"
                              value={uf.value || '__none__'}
                              onValueChange={(v) => uf.onChange(v === '__none__' ? '' : v)}
                              onSelectRow={onUnitSelected}
                              leadingOptions={[{ value: '__none__', label: '-- Pilih --' }]}
                              selectedOption={
                                rowUnit
                                  ? {
                                      value: rowUnit.id,
                                      label: `${rowUnit.code}${rowUnit.name ? ` (${rowUnit.name})` : ''}`,
                                    }
                                  : null
                              }
                              excludeValues={[
                                ...(baseUnitId ? [baseUnitId] : []),
                                ...usedUnitIds,
                              ]}
                              mapOption={(u) => ({
                                value: u.id,
                                label: `${u.code}${u.name ? ` (${u.name})` : ''}`,
                              })}
                              placeholder="-- Pilih --"
                              searchPlaceholder="Cari satuan…"
                              emptyMessage="Satuan tidak ditemukan."
                              className={cn(
                                'h-8 min-h-0 rounded-[7px] px-2 text-[12px]',
                                (isSameAsBase || rowErr?.unitId) && 'border-[#a52b22]',
                              )}
                              ariaLabel="Satuan konversi"
                            />
                          </td>
                          <td className="px-3 py-2 align-top">
                            <Controller
                              control={control}
                              name={`conversions.${index}.conversionFactor`}
                              render={({ field: f }) => (
                                <div>
                                  <input
                                    type="number"
                                    min={2}
                                    max={10000}
                                    value={f.value || ''}
                                    onChange={(e) => {
                                      const next = Number(e.target.value);
                                      const row = conversions[index];
                                      const prevFactor = row?.conversionFactor ?? 0;
                                      const currentCost = row?.unitCost ?? 0;
                                      f.onChange(next);
                                      // Follow the base cost until the cost is manually changed
                                      if (
                                        currentCost === 0 ||
                                        currentCost === baseCost * prevFactor
                                      ) {
                                        setValue(`conversions.${index}.unitCost`, baseCost * next);
                                      }
                                    }}
                                    aria-invalid={Boolean(rowErr?.conversionFactor)}
                                    className={cn(
                                      'h-8 w-20 rounded-[7px] border border-[#e2e6ec] bg-white px-2 text-[12px] tabular-nums focus:border-[#0f6d5f] focus:outline-none',
                                      rowErr?.conversionFactor && 'border-[#a52b22]',
                                    )}
                                  />
                                  {rowUnitCode && baseUnitCode && (
                                    <span className="mt-0.5 block whitespace-nowrap text-[10px] text-[#8a94a3]">
                                      1 {rowUnitCode} = {f.value || 0} {baseUnitCode}
                                    </span>
                                  )}
                                </div>
                              )}
                            />
                          </td>
                          <td className="px-3 py-2 align-top">
                            <Controller
                              control={control}
                              name={`conversions.${index}.barcode`}
                              render={({ field: f }) => (
                                <input
                                  type="text"
                                  maxLength={64}
                                  value={f.value ?? ''}
                                  onChange={(e) => f.onChange(e.target.value || null)}
                                  placeholder="Opsional"
                                  aria-invalid={Boolean(rowErr?.barcode)}
                                  className={cn(
                                    'h-8 w-32 rounded-[7px] border border-[#e2e6ec] bg-white px-2 text-[12px] font-mono focus:border-[#0f6d5f] focus:outline-none',
                                    rowErr?.barcode && 'border-[#a52b22]',
                                  )}
                                />
                              )}
                            />
                          </td>
                          <td className="px-3 py-2 align-top">
                            <Controller
                              control={control}
                              name={`conversions.${index}.unitCost`}
                              render={({ field: f }) => (
                                <NumericFormat
                                  value={f.value || ''}
                                  onValueChange={(v) => f.onChange(v.floatValue ?? 0)}
                                  thousandSeparator="."
                                  decimalSeparator=","
                                  prefix="Rp "
                                  allowNegative={false}
                                  aria-invalid={Boolean(rowErr?.unitCost)}
                                  className={cn(
                                    'h-8 w-32 rounded-[7px] border border-[#e2e6ec] bg-white px-2 text-[12px] tabular-nums focus:border-[#0f6d5f] focus:outline-none',
                                    rowErr?.unitCost && 'border-[#a52b22]',
                                  )}
                                />
                              )}
                            />
                          </td>
                          <td className="px-3 py-2 text-right align-top">
                            <button
                              type="button"
                              onClick={() => remove(index)}
                              className="rounded-[6px] p-1.5 text-[#8a94a3] hover:bg-[#fbe8e5] hover:text-[#a52b22] transition-colors"
                              aria-label="Hapus"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                        {messages.length > 0 && (
                          <tr>
                            <td colSpan={5} className="px-3 pb-2">
                              {messages.map((message, i) => (
                                <p key={i} className="text-[11px] text-[#a52b22]">
                                  {message}
                                </p>
                              ))}
                            </td>
                          </tr>
                        )}
                      </>
                    );
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {fields.length > 0 && (
        <p className="border-t border-[#e2e6ec] px-4 py-2 text-[11px] text-[#8a94a3]">
          Harga pokok konversi terisi otomatis dari harga pokok dasar × konversi; bisa diubah
          manual.
        </p>
      )}
    </div>
  );
}
