'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import type { ExportDocument } from './document';
import {
  downloadCsvDocument,
  downloadXlsxDocument,
  openPrintWindow,
  writePrintDocument,
  type ExportFormat,
} from './browser';

/** Shared export runner: handles busy state, async document build, print popup, and errors. */
export function useExportDocument() {
  const [exporting, setExporting] = useState<ExportFormat | null>(null);

  const run = useCallback(
    async (
      format: ExportFormat,
      build: () => Promise<ExportDocument | null> | ExportDocument | null,
    ) => {
      if (exporting) return;
      // Open print tab before awaiting data so browsers treat it as part of the click.
      const printWindow = format === 'print' ? openPrintWindow() : null;
      if (format === 'print' && !printWindow) {
        toast.error('Popup diblokir. Izinkan popup untuk mencetak laporan.');
        return;
      }

      setExporting(format);
      try {
        const doc = await build();
        if (!doc) {
          printWindow?.close();
          return;
        }
        if (format === 'csv') downloadCsvDocument(doc);
        else if (format === 'xlsx') await downloadXlsxDocument(doc);
        else writePrintDocument(printWindow!, doc);
      } catch (error) {
        printWindow?.close();
        toast.error(error instanceof Error ? error.message : 'Gagal mengekspor laporan. Coba lagi.');
      } finally {
        setExporting(null);
      }
    },
    [exporting],
  );

  return { exporting, run };
}
