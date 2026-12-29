'use client';

import { useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ExportDocument } from './document';
import {
  downloadCsvDocument,
  downloadXlsxDocument,
  openPrintWindow,
  writePrintDocument,
  type ExportFormat,
} from './browser';
import { runExportDocument } from './runner';

/** Shared export runner: handles busy state, async document build, print popup, and errors. */
export function useExportDocument() {
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const busyRef = useRef(false);

  const run = useCallback(
    async (
      format: ExportFormat,
      build: () => Promise<ExportDocument | null> | ExportDocument | null,
    ) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setExporting(format);
      try {
        await runExportDocument(format, build, {
          openPrintWindow,
          downloadCsv: downloadCsvDocument,
          downloadXlsx: downloadXlsxDocument,
          writePrint: writePrintDocument,
          notifyError: (message) => toast.error(message),
        });
      } finally {
        busyRef.current = false;
        setExporting(null);
      }
    },
    [],
  );

  return { exporting, run };
}
