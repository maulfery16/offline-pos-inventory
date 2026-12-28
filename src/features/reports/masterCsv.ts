/**
 * Builds CSV exports for the master report (products, suppliers, customers).
 */

import { escapeCsvCell } from '@/shared/utils/csv';

export type MasterType = 'products' | 'suppliers' | 'customers';

export interface MasterProductRow {
  sku: string;
  name: string;
  itemType: string;
  categoryName: string | null;
  brandName: string | null;
  unitName: string | null;
  basePrice: number;
  stockQty: number;
  stockValue: number;
}

export interface MasterSupplierRow {
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
}

export interface MasterCustomerRow {
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  groupName: string;
  groupDiscount: number;
}

export type MasterRow = MasterProductRow | MasterSupplierRow | MasterCustomerRow;

const line = (cells: Array<string | number | null>) => cells.map(escapeCsvCell).join(',');

/**
 * Builds the master-data report CSV for products, suppliers, or customers.
 *
 * @param type - Dataset to export.
 * @param rows - Rows for the selected dataset.
 * @returns CSV string.
 */
export function buildMasterCsv(type: MasterType, rows: MasterRow[]): string {
  if (type === 'products') {
    return [
      line(['SKU', 'Nama', 'Jenis', 'Kategori', 'Merek', 'Satuan', 'Harga Jual', 'Stok', 'Nilai Stok']),
      ...(rows as MasterProductRow[]).map((row) =>
        line([
          row.sku,
          row.name,
          row.itemType,
          row.categoryName,
          row.brandName,
          row.unitName,
          row.basePrice,
          row.stockQty,
          row.stockValue,
        ]),
      ),
    ].join('\n');
  }
  if (type === 'suppliers') {
    return [
      line(['Kode', 'Nama', 'Telepon', 'Email']),
      ...(rows as MasterSupplierRow[]).map((row) =>
        line([row.code, row.name, row.phone, row.email]),
      ),
    ].join('\n');
  }
  return [
    line(['Kode', 'Nama', 'Grup', 'Diskon Grup (%)', 'Telepon', 'Email']),
    ...(rows as MasterCustomerRow[]).map((row) =>
      line([row.code, row.name, row.groupName, row.groupDiscount, row.phone, row.email]),
    ),
  ].join('\n');
}
