/**
 * Browser delivery for export documents: CSV/XLSX download and print window.
 */
import { serializeCsv, type ExportDocument } from './document';
import { buildPrintHtml } from './print';

export type ExportFormat = 'xlsx' | 'csv' | 'print';

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function downloadCsvDocument(doc: ExportDocument): void {
  const blob = new Blob([serializeCsv(doc)], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, `${doc.filename}.csv`);
}

export async function downloadXlsxDocument(doc: ExportDocument): Promise<void> {
  const { buildXlsxArrayBuffer } = await import('./xlsx');
  const blob = new Blob([buildXlsxArrayBuffer(doc)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  downloadBlob(blob, `${doc.filename}.xlsx`);
}

export function openPrintWindow(): Window | null {
  return window.open('', '_blank', 'width=1100,height=800');
}

export function writePrintDocument(win: Window, doc: ExportDocument): void {
  win.document.write(buildPrintHtml(doc));
  win.document.close();
  win.focus();
}
