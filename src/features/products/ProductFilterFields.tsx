/**
 * Shared product-list filter fields used by the desktop popover and mobile sheet.
 */
'use client';

import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';
import {
  SearchableSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select';
import { ITEM_TYPE_OPTIONS } from '@/shared/constants/itemType';

export type ProductStatusFilter = 'active' | 'inactive' | 'all';
export type ProductSortField = 'name' | 'sku' | 'defaultPrice';
export type ProductSortDir = 'asc' | 'desc';

export interface ProductFilterValues {
  status: ProductStatusFilter;
  itemType: string;
  unitId: string;
  unitLabel: string;
  categoryId: string;
  categoryLabel: string;
  brandId: string;
  brandLabel: string;
  sortField: ProductSortField;
  sortDir: ProductSortDir;
}

export const DEFAULT_PRODUCT_FILTERS: ProductFilterValues = {
  status: 'active',
  itemType: '',
  unitId: '',
  unitLabel: '',
  categoryId: '',
  categoryLabel: '',
  brandId: '',
  brandLabel: '',
  sortField: 'name',
  sortDir: 'asc',
};

export const PRODUCT_STATUS_LABELS: Record<ProductStatusFilter, string> = {
  active: 'Aktif',
  inactive: 'Nonaktif',
  all: 'Semua',
};

export const PRODUCT_SORT_OPTIONS = [
  { value: 'name:asc', label: 'Nama A–Z' },
  { value: 'name:desc', label: 'Nama Z–A' },
  { value: 'sku:asc', label: 'Kode A–Z' },
  { value: 'sku:desc', label: 'Kode Z–A' },
  { value: 'defaultPrice:asc', label: 'Harga terendah' },
  { value: 'defaultPrice:desc', label: 'Harga tertinggi' },
];

const ALL = '__all__';

interface ProductFilterFieldsProps {
  idPrefix: string;
  value: ProductFilterValues;
  onChange: (_patch: Partial<ProductFilterValues>) => void;
}

export function ProductFilterFields({
  idPrefix,
  value,
  onChange,
}: ProductFilterFieldsProps) {
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1">
          <label
            htmlFor={`${idPrefix}-status`}
            className="text-[12px] font-medium text-[#5a6675]"
          >
            Status
          </label>
          <Select
            value={value.status}
            onValueChange={(next) =>
              onChange({ status: next as ProductStatusFilter })
            }
          >
            <SelectTrigger
              id={`${idPrefix}-status`}
              className="h-11 min-h-0 w-full text-[14px] sm:h-10"
              aria-label="Filter status produk"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Aktif</SelectItem>
              <SelectItem value="inactive">Nonaktif</SelectItem>
              <SelectItem value="all">Semua</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1">
          <label
            htmlFor={`${idPrefix}-sort`}
            className="text-[12px] font-medium text-[#5a6675]"
          >
            Urutkan
          </label>
          <Select
            value={`${value.sortField}:${value.sortDir}`}
            onValueChange={(next) => {
              const [sortField, sortDir] = next.split(':') as [
                ProductSortField,
                ProductSortDir,
              ];
              onChange({ sortField, sortDir });
            }}
          >
            <SelectTrigger
              id={`${idPrefix}-sort`}
              className="h-11 min-h-0 w-full text-[14px] sm:h-10"
              aria-label="Urutkan produk"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRODUCT_SORT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
        <div className="grid gap-1">
          <label
            htmlFor={`${idPrefix}-item-type`}
            className="text-[12px] font-medium text-[#5a6675]"
          >
            Tipe
          </label>
          <SearchableSelect
            id={`${idPrefix}-item-type`}
            value={value.itemType || ALL}
            onValueChange={(next) =>
              onChange({ itemType: next === ALL ? '' : next })
            }
            ariaLabel="Filter tipe item"
            searchPlaceholder="Cari tipe…"
            options={[
              { value: ALL, label: 'Semua tipe' },
              ...ITEM_TYPE_OPTIONS.map((opt) => ({
                value: opt.value as string,
                label: opt.label,
              })),
            ]}
            className="h-11 min-h-0 w-full text-[14px] sm:h-10"
          />
        </div>

        <div className="grid gap-1">
          <label
            htmlFor={`${idPrefix}-unit`}
            className="text-[12px] font-medium text-[#5a6675]"
          >
            Satuan
          </label>
          <AsyncSearchableSelect<{ id: string; code: string; name: string | null }>
            id={`${idPrefix}-unit`}
            endpoint="/api/units"
            value={value.unitId || ALL}
            onValueChange={(next) => {
              if (next === ALL) onChange({ unitId: '', unitLabel: '' });
              else if (next !== value.unitId) onChange({ unitId: next });
            }}
            onSelectRow={(unit) =>
              onChange({
                unitId: unit.id,
                unitLabel: unit.name ? `${unit.code} · ${unit.name}` : unit.code,
              })
            }
            selectedOption={
              value.unitId && value.unitLabel
                ? { value: value.unitId, label: value.unitLabel }
                : null
            }
            ariaLabel="Filter satuan"
            searchPlaceholder="Cari satuan…"
            leadingOptions={[{ value: ALL, label: 'Semua satuan' }]}
            mapOption={(unit) => ({
              value: unit.id,
              label: unit.name ? `${unit.code} · ${unit.name}` : unit.code,
            })}
            className="h-11 min-h-0 w-full text-[14px] sm:h-10"
          />
        </div>

        <div className="grid gap-1">
          <label
            htmlFor={`${idPrefix}-category`}
            className="text-[12px] font-medium text-[#5a6675]"
          >
            Jenis
          </label>
          <AsyncSearchableSelect<{ id: string; name: string }>
            id={`${idPrefix}-category`}
            endpoint="/api/categories"
            value={value.categoryId || ALL}
            onValueChange={(next) => {
              if (next === ALL) onChange({ categoryId: '', categoryLabel: '' });
              else if (next !== value.categoryId) onChange({ categoryId: next });
            }}
            onSelectRow={(category) =>
              onChange({
                categoryId: category.id,
                categoryLabel: category.name,
              })
            }
            selectedOption={
              value.categoryId && value.categoryLabel
                ? { value: value.categoryId, label: value.categoryLabel }
                : null
            }
            ariaLabel="Filter jenis"
            searchPlaceholder="Cari jenis…"
            leadingOptions={[{ value: ALL, label: 'Semua jenis' }]}
            mapOption={(category) => ({
              value: category.id,
              label: category.name,
            })}
            className="h-11 min-h-0 w-full text-[14px] sm:h-10"
          />
        </div>

        <div className="grid gap-1">
          <label
            htmlFor={`${idPrefix}-brand`}
            className="text-[12px] font-medium text-[#5a6675]"
          >
            Merek
          </label>
          <AsyncSearchableSelect<{ id: string; name: string }>
            id={`${idPrefix}-brand`}
            endpoint="/api/brands"
            value={value.brandId || ALL}
            onValueChange={(next) => {
              if (next === ALL) onChange({ brandId: '', brandLabel: '' });
              else if (next !== value.brandId) onChange({ brandId: next });
            }}
            onSelectRow={(brand) =>
              onChange({ brandId: brand.id, brandLabel: brand.name })
            }
            selectedOption={
              value.brandId && value.brandLabel
                ? { value: value.brandId, label: value.brandLabel }
                : null
            }
            ariaLabel="Filter merek"
            searchPlaceholder="Cari merek…"
            leadingOptions={[{ value: ALL, label: 'Semua merek' }]}
            mapOption={(brand) => ({ value: brand.id, label: brand.name })}
            className="h-11 min-h-0 w-full text-[14px] sm:h-10"
          />
        </div>
      </div>
    </div>
  );
}
