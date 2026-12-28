'use client';
import { useState } from 'react';
import { Controller, Control, FieldErrors } from 'react-hook-form';
import { Input } from '@/shared/components/ui/input';
import {
  AsyncSearchableSelect,
} from '@/shared/components/ui/async-searchable-select';
import type { SearchableSelectOption } from '@/shared/components/ui/select';
import { cn } from '@/shared/utils';
import { ITEM_TYPE_OPTIONS } from '@/shared/constants/itemType';
import type { ProductFormValues } from './schemas';
import { QuickAddOption } from './QuickAddOption';

const ITEM_TYPES = ITEM_TYPE_OPTIONS;
const NONE = '__none__';

interface GeneralTabProps {
  control: Control<ProductFormValues>;
  errors: FieldErrors<ProductFormValues>;
  selectedCategoryOption?: SearchableSelectOption | null;
  selectedBrandOption?: SearchableSelectOption | null;
}

/**
 * Renders the general information fields of the product form.
 */
export function GeneralTab({
  control,
  errors,
  selectedCategoryOption = null,
  selectedBrandOption = null,
}: GeneralTabProps) {
  const [extraCategories, setExtraCategories] = useState<SearchableSelectOption[]>([]);
  const [extraBrands, setExtraBrands] = useState<SearchableSelectOption[]>([]);
  return (
    <div className="grid gap-5">
      {/* Item Type */}
      <div className="grid gap-2">
        <label className="text-[12px] font-medium text-[#5a6675]">
          Tipe Item <span className="text-[#a52b22]">*</span>
        </label>
        <Controller
          control={control}
          name="itemType"
          render={({ field: f }) => (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ITEM_TYPES.map(opt => (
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
                    onChange={() => f.onChange(opt.value)}
                    className="sr-only"
                  />
                  <span
                    className={cn(
                      'h-3.5 w-3.5 rounded-full border-2 flex-none',
                      f.value === opt.value
                        ? 'border-[#0f6d5f] bg-[#0f6d5f]'
                        : 'border-[#c0c8d4]',
                    )}
                  />
                  {opt.label}
                </label>
              ))}
            </div>
          )}
        />
        {errors.itemType && (
          <p className="text-[11px] text-[#a52b22]">{errors.itemType.message}</p>
        )}
      </div>

      {/* Track batch & expiry */}
      <Controller
        control={control}
        name="trackExpiry"
        render={({ field: f }) => (
          <label className="flex cursor-pointer items-start gap-3 rounded-[10px] border border-[#e2e6ec] bg-[#f7f8fa] px-3 py-3">
            <input
              type="checkbox"
              checked={Boolean(f.value)}
              onChange={(event) => f.onChange(event.target.checked)}
              className="mt-0.5 h-4 w-4 flex-none accent-[#0f6d5f]"
            />
            <span>
              <span className="block text-[13px] font-medium text-[#182230]">
                Lacak batch &amp; kedaluwarsa
              </span>
              <span className="mt-0.5 block text-xs text-[#5a6675]">
                Barang masuk wajib mengisi nomor batch dan tanggal kedaluwarsa. FEFO memakai tanggal ini.
              </span>
            </span>
          </label>
        )}
      />

      {/* Item Code */}
      <Controller
        control={control}
        name="sku"
        render={({ field: f }) => (
          <Input
            {...f}
            label="Kode Item"
            required
            maxLength={50}
            placeholder="Contoh: ABN-001"
            error={errors.sku?.message}
            fullWidth
          />
        )}
      />

      {/* Item Name */}
      <Controller
        control={control}
        name="name"
        render={({ field: f }) => (
          <Input
            {...f}
            label="Nama Item"
            required
            maxLength={200}
            placeholder="Nama item"
            error={errors.name?.message}
            fullWidth
          />
        )}
      />

      {/* Category & Brand — 2 columns */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="grid gap-1.5">
          <label htmlFor="produk-jenis" className="text-[12px] font-medium text-[#5a6675]">Jenis</label>
          <Controller
            control={control}
            name="categoryId"
            render={({ field: f }) => (
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <AsyncSearchableSelect<{ id: string; name: string }>
                    id="produk-jenis"
                    endpoint="/api/categories"
                    value={f.value ?? NONE}
                    onValueChange={v => f.onChange(v === NONE ? null : v)}
                    placeholder="-- Pilih Jenis --"
                    searchPlaceholder="Cari jenis…"
                    emptyMessage="Jenis tidak ditemukan."
                    leadingOptions={[{ value: NONE, label: '-- Pilih Jenis --' }]}
                    selectedOption={selectedCategoryOption}
                    extraOptions={extraCategories}
                    mapOption={c => ({ value: c.id, label: c.name })}
                  />
                </div>
                <QuickAddOption
                  kind="category"
                  onCreated={option => {
                    f.onChange(option.id);
                    setExtraCategories(prev => [
                      ...prev,
                      { value: option.id, label: option.name ?? option.code ?? '' },
                    ]);
                  }}
                />
              </div>
            )}
          />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="produk-merek" className="text-[12px] font-medium text-[#5a6675]">Merek</label>
          <Controller
            control={control}
            name="brandId"
            render={({ field: f }) => (
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <AsyncSearchableSelect<{ id: string; name: string }>
                    id="produk-merek"
                    endpoint="/api/brands"
                    value={f.value ?? NONE}
                    onValueChange={v => f.onChange(v === NONE ? null : v)}
                    placeholder="-- Pilih Merek --"
                    searchPlaceholder="Cari merek…"
                    emptyMessage="Merek tidak ditemukan."
                    leadingOptions={[{ value: NONE, label: '-- Pilih Merek --' }]}
                    selectedOption={selectedBrandOption}
                    extraOptions={extraBrands}
                    mapOption={b => ({ value: b.id, label: b.name })}
                  />
                </div>
                <QuickAddOption
                  kind="brand"
                  onCreated={option => {
                    f.onChange(option.id);
                    setExtraBrands(prev => [
                      ...prev,
                      { value: option.id, label: option.name ?? option.code ?? '' },
                    ]);
                  }}
                />
              </div>
            )}
          />
        </div>
      </div>

      {/* Minimum stock */}
      <Controller
        control={control}
        name="reorderPoint"
        render={({ field: f }) => (
          <Input
            type="number"
            min={0}
            step={1}
            value={f.value ?? 0}
            onChange={(e) => f.onChange(Math.max(0, parseInt(e.target.value || '0', 10) || 0))}
            label="Stok minimum (reorder point)"
            error={errors.reorderPoint?.message}
            fullWidth
          />
        )}
      />

      {/* Rack */}
      <Controller
        control={control}
        name="rack"
        render={({ field: f }) => (
          <Input
            {...f}
            value={f.value ?? ''}
            onChange={e => f.onChange(e.target.value || null)}
            label="Rak"
            maxLength={100}
            placeholder="Contoh: A1-01"
            fullWidth
          />
        )}
      />

      {/* Notes */}
      <Controller
        control={control}
        name="note"
        render={({ field: f }) => {
          const val = f.value ?? '';
          return (
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[12px] font-medium text-[#5a6675]">Keterangan</label>
                <span className="text-[11px] text-[#8a94a3]">{val.length}/1000</span>
              </div>
              <textarea
                value={val}
                onChange={e => f.onChange(e.target.value || null)}
                rows={3}
                maxLength={1000}
                placeholder="Catatan internal (opsional)"
                className="w-full rounded-[10px] border border-[#e2e6ec] bg-white px-3 py-2.5 text-[13px] text-[#182230] resize-none focus:border-[#0f6d5f] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 placeholder:text-[#8a94a3]"
              />
              {errors.note && (
                <p className="text-[11px] text-[#a52b22]">{errors.note.message}</p>
              )}
            </div>
          );
        }}
      />
    </div>
  );
}
