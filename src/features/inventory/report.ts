import { escapeCsvCell } from '@/shared/utils/csv';

export interface InventoryReportCsvRow {
  productName: string;
  sku: string;
  openingQty: number;
  inQty: number;
  outQty: number;
  closingQty: number;
  inValue: number;
  outValue: number;
}

function cell(value: string | number): string {
  return escapeCsvCell(value);
}

export function buildInventoryReportCsv(
  rows: InventoryReportCsvRow[],
  meta: { from: string; to: string },
): string {
  const header = [
    'Produk', 'SKU', 'Saldo awal', 'Masuk', 'Keluar', 'Saldo akhir',
    'Nilai masuk', 'Nilai keluar',
  ];
  const lines = rows.map((row) =>
    [
      row.productName,
      row.sku,
      row.openingQty,
      row.inQty,
      row.outQty,
      row.closingQty,
      row.inValue,
      row.outValue,
    ]
      .map(cell)
      .join(','),
  );
  return `\uFEFF${[`Laporan persediaan ${meta.from} s/d ${meta.to}`, header.join(','), ...lines].join('\n')}`;
}
