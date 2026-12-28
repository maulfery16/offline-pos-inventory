/**
 * Shared date, date-stamp, document-number, and void-reason helpers for inventory documents.
 */

import { z } from 'zod';

/** YYYY-MM-DD string used by document headers. */
export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal tidak valid')
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Tanggal tidak valid');

/**
 * WIB calendar day as YYYYMMDD. Indonesia has no DST, so a fixed +07:00 offset
 * is exact; this keeps a document made after midnight from being dated yesterday.
 */
export function dateStampWIB(date: Date): string {
  return new Date(date.getTime() + 7 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, '');
}

/**
 * Builds a document number from a prefix, WIB date, and uppercase suffix.
 *
 * @param prefix - Document type prefix.
 * @param date - Document date.
 * @param suffix - Unique suffix such as a request ID fragment.
 * @returns Formatted document number.
 */
export function makeDocNumber(prefix: string, date: Date, suffix: string): string {
  return `${prefix}-${dateStampWIB(date)}-${suffix.toUpperCase()}`;
}

/** Midnight WIB for a YYYY-MM-DD document date. */
export function dateFromInput(date: string): Date {
  return new Date(`${date}T00:00:00+07:00`);
}

/**
 * True when the document's Jakarta calendar day is earlier than the day the
 * batch was received. Both sides are reduced to WIB dates so a receipt at
 * 15:30 does not reject a document dated the same day.
 */
export function isDocumentBeforeReceipt(documentDate: Date, receivedDate: Date): boolean {
  return dateStampWIB(documentDate) < dateStampWIB(receivedDate);
}

export const voidReasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'Alasan pembatalan wajib diisi')
    .max(500, 'Alasan pembatalan terlalu panjang'),
});
