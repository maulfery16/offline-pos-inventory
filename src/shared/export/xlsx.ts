/**
 * Builds an XLSX workbook from an ExportDocument. Numbers stay numeric so
 * users can sum and pivot in Excel without conversion.
 */
import writeXlsxFile from 'write-excel-file/universal-single-thread';
import { spreadsheetRows, type ExportDocument } from './document';

function sheetName(title: string): string {
  const cleaned = title.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31);
  return cleaned || 'Laporan';
}

export async function buildXlsxArrayBuffer(doc: ExportDocument): Promise<ArrayBuffer> {
  const rows = spreadsheetRows(doc);
  const columnCount = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const columns = Array.from({ length: columnCount }, (_, columnIndex) => {
    const longest = rows.reduce((max, row) => {
      const value = row[columnIndex];
      if (value == null) return max;
      return Math.max(max, String(value).length);
    }, 0);
    return { width: Math.min(40, Math.max(8, longest + 2)) };
  });

  return writeXlsxFile(rows, { sheet: sheetName(doc.title), columns }).toArrayBuffer();
}
