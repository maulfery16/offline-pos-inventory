/**
 * Builds an XLSX workbook from an ExportDocument. Numbers stay numeric so
 * users can sum and pivot in Excel without conversion.
 */
import * as XLSX from 'xlsx';
import { spreadsheetRows, type ExportDocument } from './document';

function sheetName(title: string): string {
  const cleaned = title.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31);
  return cleaned || 'Laporan';
}

export function buildXlsxArrayBuffer(doc: ExportDocument): ArrayBuffer {
  const rows = spreadsheetRows(doc);
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  const columnCount = rows.reduce((max, row) => Math.max(max, row.length), 0);
  worksheet['!cols'] = Array.from({ length: columnCount }, (_, columnIndex) => {
    const longest = rows.reduce((max, row) => {
      const value = row[columnIndex];
      if (value == null) return max;
      return Math.max(max, String(value).length);
    }, 0);
    return { wch: Math.min(40, Math.max(8, longest + 2)) };
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName(doc.title));
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
}
