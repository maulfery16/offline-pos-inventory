/**
 * Runs one export document delivery and owns print tab cleanup on every path.
 */
import type { ExportDocument } from './document';
import type { ExportFormat, PrintTarget } from './browser';

export type { PrintTarget } from './browser';

export interface ExportRunnerDeps {
  openPrintWindow: () => PrintTarget | null;
  downloadCsv: (_doc: ExportDocument) => void;
  downloadXlsx: (_doc: ExportDocument) => Promise<void>;
  writePrint: (_win: PrintTarget, _doc: ExportDocument) => void;
  notifyError: (_message: string) => void;
}

export async function runExportDocument(
  format: ExportFormat,
  build: () => Promise<ExportDocument | null> | ExportDocument | null,
  deps: ExportRunnerDeps,
): Promise<void> {
  let printWindow: PrintTarget | null = null;
  try {
    if (format === 'print') {
      printWindow = deps.openPrintWindow();
      if (!printWindow) {
        deps.notifyError('Popup diblokir. Izinkan popup untuk mencetak laporan.');
        return;
      }
    }

    const doc = await build();
    if (!doc) {
      printWindow?.close();
      return;
    }
    if (format === 'csv') deps.downloadCsv(doc);
    else if (format === 'xlsx') await deps.downloadXlsx(doc);
    else deps.writePrint(printWindow!, doc);
  } catch (error) {
    printWindow?.close();
    deps.notifyError(error instanceof Error ? error.message : 'Gagal mengekspor laporan. Coba lagi.');
  }
}
