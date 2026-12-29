/**
 * Shared export document model. One document feeds CSV, XLSX, and print output
 * so every report keeps the same rows across formats.
 */
import { escapeCsvCell } from '@/shared/utils/csv';

export type ExportCell = string | number | null | undefined;

export interface ExportSection {
  heading?: string;
  headers?: ExportCell[];
  rows: ExportCell[][];
}

export interface ExportDocument {
  title: string;
  /** Filename without extension. */
  filename: string;
  sections: ExportSection[];
}

/** Flattens sections into spreadsheet rows; sections are separated by a blank row. */
export function spreadsheetRows(doc: ExportDocument): ExportCell[][] {
  const rows: ExportCell[][] = [];
  doc.sections.forEach((section, index) => {
    if (index > 0) rows.push([]);
    if (section.heading) rows.push([section.heading]);
    if (section.headers) rows.push(section.headers);
    rows.push(...section.rows);
  });
  return rows;
}

/** Semicolon-separated CSV with a UTF-8 BOM so Indonesian Excel opens columns directly. */
export function serializeCsv(doc: ExportDocument): string {
  const body = spreadsheetRows(doc)
    .map((row) => row.map(escapeCsvCell).join(';'))
    .join('\n');
  return `\uFEFF${body}`;
}
