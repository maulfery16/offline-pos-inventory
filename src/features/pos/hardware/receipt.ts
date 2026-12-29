/**
 * ESC/POS receipt + HTML fallback builder.
 * Produces a Uint8Array for WebUSB thermal printers, or print-safe HTML.
 */

export type PaperWidth = 58 | 80;
export type PrinterCodepage = 'CP437' | 'CP1252';

export interface PrinterProfile {
  paperWidth: PaperWidth;
  codepage: PrinterCodepage;
}

export const DEFAULT_PRINTER_PROFILE: PrinterProfile = {
  paperWidth: 58,
  codepage: 'CP437',
};

/**
 * Normalizes an untrusted stored printer profile to supported paper width and codepage.
 *
 * @param raw - Stored or user-supplied profile.
 * @returns Valid printer profile with defaults.
 */
export function normalizePrinterProfile(raw: unknown): PrinterProfile {
  const value = (raw ?? {}) as Partial<PrinterProfile>;
  return {
    paperWidth: value.paperWidth === 80 ? 80 : 58,
    codepage: value.codepage === 'CP1252' ? 'CP1252' : 'CP437',
  };
}

export interface ReceiptData {
  storeName: string;
  branchName: string;
  receiptRef: string;
  transactionDate: Date;
  items: Array<{
    name: string;
    quantity: number;
    unitCode?: string;
    sellingPrice: number;
  }>;
  subtotal: number;
  discount?: number;
  rounding?: number;
  total?: number;
  paymentMethod: string;
  paymentReference?: string | null;
  cashReceived: number;
  change: number;
}

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

const CMD_INIT = [ESC, 0x40];
const CMD_ALIGN_CENTER = [ESC, 0x61, 0x01];
const CMD_ALIGN_LEFT = [ESC, 0x61, 0x00];
const CMD_CUT = [GS, 0x56, 0x42, 0x03];

/**
 * Returns the printable character width for the selected paper size.
 *
 * @param profile - Printer profile.
 * @returns 32 or 48 characters.
 */
export function printerLineWidth(profile: PrinterProfile): number {
  return profile.paperWidth === 80 ? 48 : 32;
}

/** Transliterates common Unicode punctuation to ASCII so ESC/POS printers don't print mojibake. */
export function sanitizeReceiptText(input: string, codepage: PrinterCodepage = 'CP437'): string {
  const ascii = String(input ?? '')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u2713\u2714]/g, '')
    .replace(/\t/g, ' ');

  let out = '';
  for (const ch of ascii) {
    const code = ch.codePointAt(0) ?? 63;
    if (code >= 0x20 && code <= 0x7e) {
      out += ch;
    } else if (codepage === 'CP1252' && code >= 0xa0 && code <= 0xff) {
      out += ch;
    } else {
      out += '?';
    }
  }
  return out;
}

function encodeText(text: string, codepage: PrinterCodepage): Uint8Array {
  const safe = sanitizeReceiptText(text, codepage);
  const bytes = new Uint8Array(safe.length);
  for (let i = 0; i < safe.length; i++) bytes[i] = safe.charCodeAt(i) & 0xff;
  return bytes;
}

/**
 * Wraps receipt text to a character width while breaking long tokens.
 *
 * @param text - Raw receipt line.
 * @param width - Maximum characters per line.
 * @returns Wrapped lines.
 */
export function wrapReceiptText(text: string, width: number): string[] {
  const safe = String(text ?? '');
  if (!safe) return [''];
  if (safe.length <= width) return [safe];
  const lines: string[] = [];
  let current = '';
  for (const word of safe.split(/\s+/)) {
    if (word.length > width) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += width) {
        lines.push(word.slice(i, i + width));
      }
      continue;
    }
    if (!current) current = word;
    else if (current.length + 1 + word.length <= width) current += ` ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatRupiah(amount: number): string {
  const value = Math.round(amount);
  return `Rp ${value.toLocaleString('id-ID')}`;
}

export { formatRupiah };

/**
 * Builds an ESC/POS receipt byte buffer, including formatting and cut commands.
 *
 * @param data - Receipt content and totals.
 * @param profile - Printer paper and codepage profile.
 * @returns ESC/POS command buffer.
 */
export function buildReceipt(
  data: ReceiptData,
  profile: PrinterProfile = DEFAULT_PRINTER_PROFILE,
): Uint8Array {
  const width = printerLineWidth(profile);
  const segments: Uint8Array[] = [];
  const push = (bytes: number[]) => segments.push(new Uint8Array(bytes));
  const text = (str: string) => segments.push(encodeText(str, profile.codepage));
  const lf = () => push([LF]);
  const separator = () => {
    text('-'.repeat(width));
    lf();
  };

  push(CMD_INIT);
  // ESC t n: select code page (0 = CP437, 16 = Windows-1252 on common ESC/POS printers)
  push([ESC, 0x74, profile.codepage === 'CP1252' ? 16 : 0]);

  push(CMD_ALIGN_CENTER);
  for (const line of wrapReceiptText(data.storeName, width)) {
    text(line);
    lf();
  }
  for (const line of wrapReceiptText(data.branchName, width)) {
    text(line);
    lf();
  }

  push(CMD_ALIGN_LEFT);
  text(data.transactionDate.toLocaleString('id-ID'));
  lf();
  text(data.receiptRef);
  lf();
  separator();

  for (const item of data.items) {
    for (const line of wrapReceiptText(item.name, width)) {
      text(line);
      lf();
    }
    const qtyLabel = item.unitCode ? `${item.quantity} ${item.unitCode}` : `${item.quantity}`;
    text(`  ${qtyLabel} x ${formatRupiah(item.sellingPrice)}`);
    lf();
  }

  separator();
  text(`Subtotal:${formatRupiah(data.subtotal)}`);
  lf();
  if (data.discount && data.discount > 0) {
    text(`Diskon:-${formatRupiah(data.discount)}`);
    lf();
  }
  if (data.rounding && data.rounding !== 0) {
    text(`Pembulatan:${data.rounding > 0 ? '+' : '-'}${formatRupiah(Math.abs(data.rounding))}`);
    lf();
  }
  if (typeof data.total === 'number') {
    text(`Total:${formatRupiah(data.total)}`);
    lf();
  }
  text(`Pembayaran:${data.paymentMethod}`);
  lf();
  if (data.paymentReference) {
    text(`Ref:${data.paymentReference}`);
    lf();
  }
  const isCash = String(data.paymentMethod ?? '').trim().toLowerCase() === 'tunai';
  if (isCash && data.cashReceived > 0) {
    text(`Diterima:${formatRupiah(data.cashReceived)}`);
    lf();
  }
  if (isCash) {
    text(`Kembalian:${formatRupiah(data.change)}`);
    lf();
  }

  push([LF, LF, LF]);
  push(CMD_CUT);

  const totalLength = segments.reduce((sum, seg) => sum + seg.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const seg of segments) {
    result.set(seg, offset);
    offset += seg.length;
  }
  return result;
}

/**
 * Escapes a value for safe interpolation into receipt HTML.
 *
 * @param value - Value to escape.
 * @returns HTML-safe string.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Print-safe HTML fallback (browser print dialog / iframe). */
export function buildReceiptHtml(
  data: ReceiptData,
  profile: PrinterProfile = DEFAULT_PRINTER_PROFILE,
): string {
  const widthPx = profile.paperWidth === 80 ? 300 : 220;
  const itemRows = data.items
    .map(
      (item) => `<tr>
        <td>${escapeHtml(item.name)}</td>
        <td style="text-align:right;white-space:nowrap">${escapeHtml(item.quantity)}${item.unitCode ? ` ${escapeHtml(item.unitCode)}` : ''}x</td>
        <td style="text-align:right;white-space:nowrap">${escapeHtml(formatRupiah(item.sellingPrice))}</td>
      </tr>`,
    )
    .join('');

  const discountRow =
    data.discount && data.discount > 0
      ? `<tr><td>Diskon</td><td class="right">-${escapeHtml(formatRupiah(data.discount))}</td></tr>`
      : '';
  const roundingRow =
    data.rounding && data.rounding !== 0
      ? `<tr><td>Pembulatan</td><td class="right">${data.rounding > 0 ? '+' : '-'}${escapeHtml(formatRupiah(Math.abs(data.rounding)))}</td></tr>`
      : '';
  const totalRow =
    typeof data.total === 'number'
      ? `<tr><td><strong>Total</strong></td><td class="right"><strong>${escapeHtml(formatRupiah(data.total))}</strong></td></tr>`
      : '';
  const referenceRow = data.paymentReference
    ? `<tr><td>Ref</td><td class="right">${escapeHtml(data.paymentReference)}</td></tr>`
    : '';
  const isCash = String(data.paymentMethod ?? '').trim().toLowerCase() === 'tunai';
  const cashRow =
    isCash && data.cashReceived > 0
      ? `<tr><td>Diterima</td><td class="right">${escapeHtml(formatRupiah(data.cashReceived))}</td></tr>`
      : '';
  const changeRow = isCash
    ? `<tr><td>Kembalian</td><td class="right">${escapeHtml(formatRupiah(data.change))}</td></tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Struk</title>
  <style>
    body { font-family: monospace; font-size: 12px; margin: 0; padding: 8px; width: ${widthPx}px; }
    h2, h3 { margin: 4px 0; text-align: center; word-break: break-word; }
    p { margin: 2px 0; text-align: center; }
    table { width: 100%; border-collapse: collapse; }
    td { padding: 2px 0; vertical-align: top; }
    hr { border: none; border-top: 1px dashed #000; }
    .right { text-align: right; white-space: nowrap; }
  </style>
</head>
<body>
  <h2>${escapeHtml(data.storeName)}</h2>
  <h3>${escapeHtml(data.branchName)}</h3>
  <p>${escapeHtml(data.transactionDate.toLocaleString('id-ID'))}</p>
  <p>${escapeHtml(data.receiptRef)}</p>
  <hr />
  <table>${itemRows}</table>
  <hr />
  <table>
    <tr><td>Subtotal</td><td class="right">${escapeHtml(formatRupiah(data.subtotal))}</td></tr>
    ${discountRow}
    ${roundingRow}
    ${totalRow}
    <tr><td>Pembayaran</td><td class="right">${escapeHtml(data.paymentMethod)}</td></tr>
    ${referenceRow}
    ${cashRow}
    ${changeRow}
  </table>
</body>
</html>`;
}
