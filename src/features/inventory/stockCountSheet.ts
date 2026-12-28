/**
 * Builds printable stock-count sheets and CSV exports.
 */

import { formatDate } from '@/shared/utils';
import { escapeCsvCell } from '@/shared/utils/csv';

export interface SheetRow {
  productName: string;
  sku: string;
  category: string | null;
  rack: string | null;
  batchNumber: string;
  expiryDate: Date | null;
  systemQty: number;
}

/**
 * Escapes text for safe interpolation into generated HTML.
 *
 * @param value - Raw text.
 * @returns HTML-safe text.
 */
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

/** Spreadsheet version of the count sheet; Excel gets a UTF-8 BOM. */
export function buildStockCountCsv(rows: SheetRow[]): string {
  const header = [
    'Barang', 'SKU', 'Kategori', 'Rak', 'Batch', 'Kedaluwarsa',
    'Stok sistem', 'Fisik', 'Selisih',
  ];
  const lines = rows.map((row) =>
    [
      row.productName,
      row.sku,
      row.category ?? '',
      row.rack ?? '',
      row.batchNumber,
      row.expiryDate ? formatDate(row.expiryDate) : '',
      row.systemQty,
      '',
      '',
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  return `\uFEFF${[header.join(','), ...lines].join('\n')}`;
}
