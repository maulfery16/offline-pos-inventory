/**
 * Builds printable stock-out sheets and labels.
 */

import { formatDate } from '@/shared/utils';
import { escapeHtml } from './stockCountSheet';
import { STOCK_OUT_REASON_LABELS, type StockOutReason } from './stockOut';

export interface StockOutSheetItem {
  productName: string;
  sku: string;
  batchNumber: string | null;
  expiryDate: string | null;
  qty: number;
  unitCost: number;
}

export interface StockOutSheet {
  documentNumber: string;
  outDate: string;
  reason: string;
  notes: string | null;
  supplierName: string | null;
  totalCost: number;
  userName: string | null;
  items: StockOutSheetItem[];
}

/**
 * Builds printable HTML for a posted stock-out document.
 *
 * @param doc - Stock-out header and line data.
 * @returns Complete HTML document.
 */
export function buildStockOutSheetHtml(doc: StockOutSheet): string {
  const rows = doc.items
    .map(
      (item, index) => `
        <tr>
          <td class="num">${index + 1}</td>
          <td><strong>${escapeHtml(item.productName)}</strong><div class="muted">${escapeHtml(item.sku)}</div></td>
          <td>${escapeHtml(item.batchNumber || '—')}</td>
          <td>${item.expiryDate ? escapeHtml(formatDate(item.expiryDate)) : '—'}</td>
          <td class="num">${item.qty}</td>
          <td class="num">${item.unitCost.toLocaleString('id-ID')}</td>
          <td class="num">${(item.qty * item.unitCost).toLocaleString('id-ID')}</td>
        </tr>`,
    )
    .join('');

  const reason = STOCK_OUT_REASON_LABELS[doc.reason as StockOutReason] ?? doc.reason;

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Barang keluar ${escapeHtml(doc.documentNumber)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: ui-sans-serif, system-ui, sans-serif; color: #182230; margin: 24px; font-size: 12px; }
  h1 { font-size: 16px; margin: 0 0 4px; }
  p { margin: 0 0 4px; color: #5a6675; }
  .meta { margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #cbd2dc; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f2f4f7; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .muted { color: #5a6675; font-size: 10px; margin-top: 2px; }
  .total { margin-top: 12px; text-align: right; font-size: 13px; font-weight: 700; }
  @page { size: A4; margin: 12mm; }
</style>
</head>
<body>
  <h1>Dokumen barang keluar</h1>
  <div class="meta">
    <p>Nomor: <strong>${escapeHtml(doc.documentNumber)}</strong></p>
    <p>Tanggal: ${escapeHtml(formatDate(doc.outDate))} · Alasan: ${escapeHtml(reason)}</p>
    ${doc.supplierName ? `<p>Supplier: ${escapeHtml(doc.supplierName)}</p>` : ''}
    ${doc.notes ? `<p>Catatan: ${escapeHtml(doc.notes)}</p>` : ''}
    <p>Petugas: ${escapeHtml(doc.userName ?? 'Admin')}</p>
  </div>
  <table>
    <thead>
      <tr><th>No</th><th>Barang</th><th>Batch</th><th>Kedaluwarsa</th><th>Qty</th><th>HPP</th><th>Nilai</th></tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="total">Total nilai: Rp ${doc.totalCost.toLocaleString('id-ID')}</p>
</body>
</html>`;
}
