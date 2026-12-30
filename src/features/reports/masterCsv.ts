/**
 * Builds export data for the master report (products, suppliers, customers).
 */

import { serializeCsv } from '@/shared/export/document';
import type { ExportDocument } from '@/shared/export/document';
import { wibDate } from './reportRange';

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

/** Builds the shared export document for the master-data report. */
export function buildMasterExport(type: MasterType, rows: MasterRow[]): ExportDocument {
  const title =
    type === 'products'
      ? 'Laporan master produk'
      : type === 'suppliers'
        ? 'Laporan master supplier'
        : 'Laporan master pelanggan';
  const sections =
    type === 'products'
      ? [
          {
            headers: ['SKU', 'Nama', 'Jenis', 'Kategori', 'Merek', 'Satuan', 'Harga Jual', 'Stok', 'Nilai Stok'],
            rows: (rows as MasterProductRow[]).map((row) => [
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
          },
        ]
      : type === 'suppliers'
        ? [
            {
              headers: ['Kode', 'Nama', 'Telepon', 'Email'],
              rows: (rows as MasterSupplierRow[]).map((row) => [
                row.code,
                row.name,
                row.phone,
                row.email,
              ]),
            },
          ]
        : [
            {
              headers: ['Kode', 'Nama', 'Grup', 'Diskon Grup (%)', 'Telepon', 'Email'],
              rows: (rows as MasterCustomerRow[]).map((row) => [
                row.code,
                row.name,
                row.groupName,
                row.groupDiscount,
                row.phone,
                row.email,
              ]),
            },
          ];
  return {
    title,
    filename: `laporan-master-${type}-${wibDate(Date.now())}`,
    sections,
  };
}

/** Semicolon-separated CSV for the master-data report. */
export function buildMasterCsv(type: MasterType, rows: MasterRow[]): string {
  return serializeCsv(buildMasterExport(type, rows));
}
