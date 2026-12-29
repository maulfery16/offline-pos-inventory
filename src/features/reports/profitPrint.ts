/**
 * Loads all report rows and builds the printable profit report sheet.
 */
import { apiFetch } from '@/core/auth/client';
import { formatIDR } from '@/shared/utils';
import type { PaginationMeta } from '@/shared/utils/pagination';

export interface ProfitPrintProduct {
  productName: string;
  sku: string;
  quantity: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
}

export interface ProfitPrintShift {
  closedAt: string;
  transactionCount: number;
  totalRevenue: number;
  expectedCash: number;
  physicalCash: number;
  variance: number;
  status: string;
}

export interface ProfitSheetInput {
  from: string;
  to: string;
  scopeLabel: string;
  totalRevenue: number;
  totalRounding: number;
  totalCOGS: number;
  grossProfit: number;
  grossMarginPct: string;
  transactionCount: number;
  products: ProfitPrintProduct[];
  shifts: ProfitPrintShift[];
}

export async function fetchAllProfitProducts(params: {
  from: string;
  to: string;
  allBranches: boolean;
}): Promise<ProfitPrintProduct[]> {
  const allItems: ProfitPrintProduct[] = [];
  let pageNo = 1;
  let totalPages = 1;

  do {
    const qs = new URLSearchParams({
      from: params.from,
      to: params.to,
      page: String(pageNo),
      limit: '100',
    });
    if (params.allBranches) qs.set('branchId', 'all');
    const res = await apiFetch(`/api/reports/profit?${qs.toString()}`);
    if (!res.ok) throw new Error('Gagal memuat laporan laba untuk dicetak');
    const chunk = (await res.json()) as {
      items?: ProfitPrintProduct[];
      pagination?: PaginationMeta;
    };
    allItems.push(
      ...(chunk.items ?? []).map((item) => ({
        productName: item.productName,
        sku: item.sku,
        quantity: item.quantity,
        revenue: item.revenue,
        cogs: item.cogs,
        grossProfit: item.grossProfit,
      })),
    );
    totalPages = chunk.pagination?.totalPages ?? 1;
    pageNo += 1;
  } while (pageNo <= totalPages);

  return allItems;
}

export async function fetchAllProfitShifts(params: {
  allBranches: boolean;
}): Promise<ProfitPrintShift[]> {
  const allShifts: ProfitPrintShift[] = [];
  let pageNo = 1;
  let totalPages = 1;

  do {
    const qs = new URLSearchParams({
      page: String(pageNo),
      limit: '100',
    });
    if (params.allBranches) qs.set('branchId', 'all');
    const res = await apiFetch(`/api/reports/shift?${qs.toString()}`);
    if (!res.ok) throw new Error('Gagal memuat riwayat shift untuk dicetak');
    const chunk = (await res.json()) as {
      data?: ProfitPrintShift[];
      pagination?: PaginationMeta;
    };
    allShifts.push(
      ...(chunk.data ?? []).map((shift) => ({
        closedAt: shift.closedAt,
        transactionCount: shift.transactionCount,
        totalRevenue: shift.totalRevenue,
        expectedCash: shift.expectedCash,
        physicalCash: shift.physicalCash,
        variance: shift.variance,
        status: shift.status,
      })),
    );
    totalPages = chunk.pagination?.totalPages ?? 1;
    pageNo += 1;
  } while (pageNo <= totalPages);

  return allShifts;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Printable profit report: summary, all products, and all closed shifts. */
export function buildProfitSheetHtml(input: ProfitSheetInput): string {
  const productRows = input.products
    .map((product) => {
      const margin = product.revenue > 0 ? (product.grossProfit / product.revenue) * 100 : 0;
      return `
        <tr>
          <td><strong>${escapeHtml(product.productName)}</strong><div class="muted">${escapeHtml(product.sku)}</div></td>
          <td class="num">${product.quantity}</td>
          <td class="num">${escapeHtml(formatIDR(product.revenue))}</td>
          <td class="num">${escapeHtml(formatIDR(product.cogs))}</td>
          <td class="num">${escapeHtml(formatIDR(product.grossProfit))}</td>
          <td class="num">${margin.toFixed(1).replace('.', ',')}%</td>
        </tr>`;
    })
    .join('');

  const shiftRows = input.shifts
    .map(
      (shift) => `
        <tr>
          <td>${escapeHtml(formatDate(shift.closedAt))} ${escapeHtml(formatTime(shift.closedAt))}</td>
          <td class="num">${shift.transactionCount}</td>
          <td class="num">${escapeHtml(formatIDR(shift.totalRevenue))}</td>
          <td class="num">${escapeHtml(formatIDR(shift.expectedCash))}</td>
          <td class="num">${escapeHtml(formatIDR(shift.physicalCash))}</td>
          <td class="num">${escapeHtml(formatIDR(shift.variance))}</td>
          <td>${shift.status === 'ok' ? 'Sesuai' : 'Perlu ditinjau'}</td>
        </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Laporan laba ${escapeHtml(input.from)} s/d ${escapeHtml(input.to)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: ui-sans-serif, system-ui, sans-serif; color: #182230; margin: 24px; font-size: 12px; }
  h1 { font-size: 16px; margin: 0 0 4px; }
  h2 { font-size: 13px; margin: 20px 0 8px; }
  p { margin: 0 0 4px; color: #5a6675; }
  .meta { margin-bottom: 16px; }
  .summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 16px; }
  .card { border: 1px solid #cbd2dc; padding: 8px; }
  .card span { display: block; color: #5a6675; font-size: 10px; }
  .card strong { display: block; margin-top: 3px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #cbd2dc; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f2f4f7; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .muted { color: #5a6675; font-size: 10px; margin-top: 2px; }
  @page { size: A4 landscape; margin: 12mm; }
</style>
</head>
<body>
  <h1>Laporan laba kotor</h1>
  <div class="meta">
    <p>Periode: <strong>${escapeHtml(input.from)} s/d ${escapeHtml(input.to)}</strong></p>
    <p>Cakupan: ${escapeHtml(input.scopeLabel)}</p>
  </div>
  <div class="summary">
    <div class="card"><span>Penjualan bersih</span><strong>${escapeHtml(formatIDR(input.totalRevenue))}</strong></div>
    <div class="card"><span>HPP aktual</span><strong>${escapeHtml(formatIDR(input.totalCOGS))}</strong></div>
    <div class="card"><span>Laba kotor</span><strong>${escapeHtml(formatIDR(input.grossProfit))}</strong></div>
    <div class="card"><span>Margin laba kotor</span><strong>${escapeHtml(input.grossMarginPct)}%</strong></div>
    <div class="card"><span>Jumlah transaksi</span><strong>${input.transactionCount}</strong></div>
    <div class="card"><span>Pembulatan</span><strong>${escapeHtml(formatIDR(input.totalRounding))}</strong></div>
  </div>
  <h2>Kontribusi laba per produk</h2>
  <table>
    <thead>
      <tr><th>Produk</th><th>Qty terjual</th><th>Penjualan</th><th>HPP</th><th>Laba kotor</th><th>Margin</th></tr>
    </thead>
    <tbody>${productRows || '<tr><td colspan="6">Tidak ada produk pada periode ini.</td></tr>'}</tbody>
  </table>
  ${
    input.shifts.length > 0
      ? `<h2>Riwayat tutup kasir</h2>
  <table>
    <thead>
      <tr><th>Waktu</th><th>Transaksi</th><th>Penjualan</th><th>Kas seharusnya</th><th>Kas fisik</th><th>Selisih</th><th>Status</th></tr>
    </thead>
    <tbody>${shiftRows}</tbody>
  </table>`
      : ''
  }
</body>
</html>`;
}
