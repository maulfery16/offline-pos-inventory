'use client';
import { Fragment } from 'react';
import {
  Controller,
  Control,
  FieldArrayWithId,
  FieldErrors,
  UseFieldArrayAppend,
  UseFieldArrayRemove,
  useWatch,
} from 'react-hook-form';
import { NumericFormat } from 'react-number-format';
import { Trash2, PlusCircle } from 'lucide-react';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';
import type { SearchableSelectOption } from '@/shared/components/ui/select';
import { cn, formatIDR } from '@/shared/utils';
import type { ProductFormValues } from './schemas';

interface UnitOption {
  id: string;
  code: string;
  name: string | null;
  /** Conversion factor to the base unit (1 for the base unit) */
  factor: number;
}

// Radix Select has no empty-string item — sentinel for "-- Pilih --"
const NONE = '__none__';

interface PriceTierTableProps {
  fields: FieldArrayWithId<ProductFormValues, 'priceTiers'>[];
  append: UseFieldArrayAppend<ProductFormValues, 'priceTiers'>;
  remove: UseFieldArrayRemove;
  control: Control<ProductFormValues>;
  errors: FieldErrors<ProductFormValues>;
  priceScheme: string;
  units: UnitOption[];
  basePrice: number;
  selectedGroupOptions?: Record<string, SearchableSelectOption>;
  onUnitSelected?: (_unit: UnitOption) => void;
}

/**
 * Renders editable price-tier rows for quantity- or customer-level product pricing.
 */
export function PriceTierTable({
  fields,
  append,
  remove,
  control,
  errors,
  priceScheme,
  units,
  basePrice,
  selectedGroupOptions = {},
  onUnitSelected,
}: PriceTierTableProps) {
  const tiers = useWatch({ control, name: 'priceTiers' }) ?? [];

  if (priceScheme === 'SINGLE') return null;

  const colCount = priceScheme === 'BY_QTY' ? 5 : priceScheme === 'BY_LEVEL' ? 4 : 3;

  // Product units without a price tier → sales fall back to the base price
  const missingUnits = units.filter((u) => !tiers.some((t) => t?.unitId === u.id));

  // Inline guard: the same level cannot appear twice for the same unit
  const isDuplicateLevel = (index: number) => {
    if (priceScheme !== 'BY_LEVEL') return false;
    const row = tiers[index];
    if (!row?.unitId || !row?.customerGroupId) return false;
    return tiers.some(
      (t, i) => i !== index && t.unitId === row.unitId && t.customerGroupId === row.customerGroupId,
    );
  };

  return (
    <div className="rounded-[10px] border border-[#e2e6ec] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 bg-[#f7f8fa] border-b border-[#e2e6ec]">
        <span className="text-[12px] font-medium text-[#5a6675]">Daftar Harga</span>
        <div className="flex items-center gap-3">
          {priceScheme === 'BY_UNIT' && missingUnits.length > 0 && (
            <button
              type="button"
              onClick={() =>
                append(
                  missingUnits.map((u) => ({
                    unitId: u.id,
                    price: Math.round(basePrice * u.factor),
                    qtyFrom: null,
                    qtyTo: null,
                    customerGroupId: null,
                  })) as ProductFormValues['priceTiers'],
                )
              }
              className="text-[12px] font-medium text-[#0f6d5f] hover:opacity-80 transition-opacity"
            >
              Isi Semua Satuan
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              append({
                unitId: '',
                price: 0,
                qtyFrom: null,
                qtyTo: null,
                customerGroupId: null,
              } as ProductFormValues['priceTiers'][0])
            }
            className="flex items-center gap-1 text-[12px] font-medium text-[#0f6d5f] hover:opacity-80 transition-opacity"
          >
            <PlusCircle className="h-3.5 w-3.5" /> Tambah Baris
          </button>
        </div>
      </div>

      {fields.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-[#8a94a3]">Belum ada baris harga.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-[#e2e6ec] bg-[#f7f8fa]">
                <th className="px-3 py-2 text-left font-medium text-[#5a6675] text-[11px]">
                  Satuan
                </th>
                {priceScheme === 'BY_QTY' && (
                  <>
                    <th className="px-3 py-2 text-left font-medium text-[#5a6675] text-[11px]">
                      Jml Dari
                    </th>
                    <th className="px-3 py-2 text-left font-medium text-[#5a6675] text-[11px]">
                      Jml Sampai
                    </th>
                  </>
                )}
                {priceScheme === 'BY_LEVEL' && (
                  <th className="px-3 py-2 text-left font-medium text-[#5a6675] text-[11px]">
                    Level Harga
                  </th>
                )}
                <th className="px-3 py-2 text-left font-medium text-[#5a6675] text-[11px]">
                  Harga Jual
                </th>
                <th className="px-3 py-2 w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e2e6ec]">
              {fields.map((field, index) => {
                const rowErr = errors.priceTiers?.[index];
                const messages = [
                  rowErr?.unitId?.message,
                  rowErr?.qtyFrom?.message,
                  rowErr?.qtyTo?.message,
                  rowErr?.customerGroupId?.message,
                  rowErr?.price?.message,
                ].filter((m): m is string => Boolean(m));
                return (
                  <Fragment key={field.id}>
                    <tr className="bg-white hover:bg-[#fafbfc]">
                      <td className="px-3 py-2">
                        <Controller
                          control={control}
                          name={`priceTiers.${index}.unitId`}
                          render={({ field: f }) => {
                            const selectedUnit = units.find((u) => u.id === f.value);
                            return (
                              <AsyncSearchableSelect<UnitOption>
                                endpoint="/api/units"
                                value={f.value || NONE}
                                onValueChange={(v) => f.onChange(v === NONE ? '' : v)}
                                onSelectRow={onUnitSelected}
                                leadingOptions={[{ value: NONE, label: '-- Pilih --' }]}
                                selectedOption={
                                  selectedUnit
                                    ? {
                                        value: selectedUnit.id,
                                        label: `${selectedUnit.code}${selectedUnit.name ? ` (${selectedUnit.name})` : ''}`,
                                      }
                                    : null
                                }
                                mapOption={(u) => ({
                                  value: u.id,
                                  label: `${u.code}${u.name ? ` (${u.name})` : ''}`,
                                })}
                                placeholder="-- Pilih --"
                                searchPlaceholder="Cari satuan…"
                                emptyMessage="Satuan tidak ditemukan."
                                className={cn(
                                  'h-8 min-h-0 rounded-[7px] px-2 text-[12px]',
                                  rowErr?.unitId && 'border-[#a52b22]',
                                )}
                                ariaLabel="Satuan harga"
                              />
                            );
                          }}
                        />
                      </td>

                      {priceScheme === 'BY_QTY' && (
                        <>
                          <td className="px-3 py-2">
                            <Controller
                              control={control}
                              name={`priceTiers.${index}.qtyFrom`}
                              render={({ field: f }) => (
                                <input
                                  type="number"
                                  min={1}
                                  value={f.value ?? ''}
                                  onChange={(e) =>
                                    f.onChange(e.target.value ? Number(e.target.value) : null)
                                  }
                                  aria-invalid={Boolean(rowErr?.qtyFrom)}
                                  className={cn(
                                    'h-8 w-20 rounded-[7px] border border-[#e2e6ec] bg-white px-2 text-[12px] tabular-nums focus:border-[#0f6d5f] focus:outline-none',
                                    rowErr?.qtyFrom && 'border-[#a52b22]',
                                  )}
                                />
                              )}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <Controller
                              control={control}
                              name={`priceTiers.${index}.qtyTo`}
                              render={({ field: f }) => (
                                <input
                                  type="number"
                                  min={1}
                                  value={f.value ?? ''}
                                  onChange={(e) =>
                                    f.onChange(e.target.value ? Number(e.target.value) : null)
                                  }
                                  placeholder="∞"
                                  aria-invalid={Boolean(rowErr?.qtyTo)}
                                  className={cn(
                                    'h-8 w-20 rounded-[7px] border border-[#e2e6ec] bg-white px-2 text-[12px] tabular-nums focus:border-[#0f6d5f] focus:outline-none',
                                    rowErr?.qtyTo && 'border-[#a52b22]',
                                  )}
                                />
                              )}
                            />
                          </td>
                        </>
                      )}

                      {priceScheme === 'BY_LEVEL' && (
                        <td className="px-3 py-2">
                          <Controller
                            control={control}
                            name={`priceTiers.${index}.customerGroupId`}
                            render={({ field: f }) => {
                              const duplicate = isDuplicateLevel(index);
                              return (
                                <div className="grid gap-1">
                                  <AsyncSearchableSelect<{
                                    id: string;
                                    code: string;
                                    name: string;
                                    priceLevel: number;
                                  }>
                                    endpoint="/api/customer-groups"
                                    value={f.value ?? NONE}
                                    onValueChange={(v) => f.onChange(v === NONE ? null : v)}
                                    ariaLabel="Level harga"
                                    searchPlaceholder="Cari level harga…"
                                    leadingOptions={[{ value: NONE, label: '-- Pilih Level --' }]}
                                    selectedOption={
                                      f.value ? selectedGroupOptions[f.value] ?? null : null
                                    }
                                    mapOption={(g) => ({
                                      value: g.id,
                                      label: `Level ${g.priceLevel} — ${g.name}`,
                                    })}
                                    className={cn(
                                      'h-8 min-h-0 rounded-[7px] px-2 text-[12px]',
                                      (duplicate || rowErr?.customerGroupId) &&
                                        'border-[#a52b22]',
                                    )}
                                  />
                                  {duplicate && !rowErr?.customerGroupId && (
                                    <span className="text-[11px] text-[#a52b22]">
                                      Level ini sudah dipakai untuk satuan yang sama
                                    </span>
                                  )}
                                </div>
                              );
                            }}
                          />
                        </td>
                      )}

                      <td className="px-3 py-2">
                        <Controller
                          control={control}
                          name={`priceTiers.${index}.price`}
                          render={({ field: f }) => (
                            <NumericFormat
                              value={f.value || ''}
                              onValueChange={(v) => f.onChange(v.floatValue ?? 0)}
                              thousandSeparator="."
                              decimalSeparator=","
                              prefix="Rp "
                              allowNegative={false}
                              aria-invalid={Boolean(rowErr?.price)}
                              className={cn(
                                'h-8 w-32 rounded-[7px] border border-[#e2e6ec] bg-white px-2 text-[12px] tabular-nums focus:border-[#0f6d5f] focus:outline-none',
                                rowErr?.price && 'border-[#a52b22]',
                              )}
                            />
                          )}
                        />
                      </td>

                      <td className="px-3 py-2 text-right">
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
                        <td colSpan={colCount} className="px-3 pb-2">
                          {messages.map((message, i) => (
                            <p key={i} className="text-[11px] text-[#a52b22]">
                              {message}
                            </p>
                          ))}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {missingUnits.length > 0 && (
        <p className="border-t border-[#e2e6ec] bg-[#fffbf0] px-4 py-2 text-[11px] text-[#8a5300]">
          Belum ada harga untuk {missingUnits.map((u) => u.code).join(', ')} — transaksi satuan
          tersebut memakai harga dasar {formatIDR(basePrice)}.
        </p>
      )}
    </div>
  );
}
