/**
 * Builds printable stock-count sheets and export data.
 */

import { formatDate } from '@/shared/utils';
import { serializeCsv } from '@/shared/export/document';
import type { ExportDocument } from '@/shared/export/document';

export interface SheetRow {
  productName: string;
  sku: string;
  category: string | null;
  rack: string | null;
  batchNumber: string;
  expiryDate: Date | null;
  systemQty: number;
}

/** Escapes text for safe interpolation into generated HTML. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Printable count sheet: system qty pre-filled, physical column left blank. */
export function buildStockCountSheetHtml({
  date,
  rows,
}: {
  date: string;
  rows: SheetRow[];
}): string {
  const body = rows
    .map(
      (row, index) => `
        <tr>
          <td class="num">${index + 1}</td>
          <td>
            <strong>${escapeHtml(row.productName)}</strong>
            <div class="muted">${escapeHtml(row.sku)}${row.category ? ` · ${escapeHtml(row.category)}` : ''}${row.rack ? ` · Rak ${escapeHtml(row.rack)}` : ''}</div>
          </td>
          <td>${escapeHtml(row.batchNumber || '—')}</td>
          <td>${row.expiryDate ? escapeHtml(formatDate(row.expiryDate)) : '—'}</td>
          <td class="num">${row.systemQty}</td>
          <td class="blank"></td>
          <td class="blank"></td>
        </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Lembar hitung opname ${escapeHtml(date)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: ui-sans-serif, system-ui, sans-serif; color: #182230; margin: 24px; font-size: 12px; }
  h1 { font-size: 16px; margin: 0 0 4px; }
  p { margin: 0 0 16px; color: #5a6675; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #cbd2dc; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f2f4f7; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .muted { color: #5a6675; font-size: 10px; margin-top: 2px; }
  .blank { width: 72px; }
  @page { size: A4; margin: 12mm; }
</style>
</head>
<body>
  <h1>Lembar hitung stok opname</h1>
  <p>Tanggal hitung: ${escapeHtml(date)} · Isi kolom fisik dan selisih saat menghitung rak.</p>
  <table>
    <thead>
      <tr>
        <th>No</th><th>Barang</th><th>Batch</th><th>Kedaluwarsa</th><th>Stok sistem</th><th>Fisik</th><th>Selisih</th>
      </tr>
    </thead>
    <tbody>${body}</tbody>
  </table>
</body>
</html>`;
}

/** Builds the shared export document for the stock-count count sheet. */
export function buildStockCountExport(
  rows: SheetRow[],
  meta?: { date?: string },
): ExportDocument {
  const title = `Lembar hitung stok opname${meta?.date ? ` ${meta.date}` : ''}`;
  return {
    title,
    filename: `opname-${meta?.date || 'draft'}`,
    sections: [
      {
        headers: [
          'Barang', 'SKU', 'Kategori', 'Rak', 'Batch', 'Kedaluwarsa',
          'Stok sistem', 'Fisik', 'Selisih',
        ],
        rows: rows.map((row) => [
          row.productName,
          row.sku,
          row.category ?? '',
          row.rack ?? '',
          row.batchNumber,
          row.expiryDate ? formatDate(row.expiryDate) : '',
          row.systemQty,
          '',
          '',
        ]),
      },
    ],
  };
}

/** Semicolon-separated spreadsheet version of the count sheet. */
export function buildStockCountCsv(rows: SheetRow[], meta?: { date?: string }): string {
  return serializeCsv(buildStockCountExport(rows, meta));
}
