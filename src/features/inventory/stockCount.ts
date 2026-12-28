/**
 * Validation schemas and helpers for stock-count documents.
 */

import { z } from 'zod';
import { dateOnlySchema, dateFromInput, dateStampWIB, makeDocNumber } from './documents';

/** One transaction can cover at most this many counted batches. */
export const MAX_STOCK_COUNT_ROWS = 2000;

export const STOCK_COUNT_REASONS = [
  'opname_mismatch',
  'cashier_error',
] as const;

export type StockCountReason = (typeof STOCK_COUNT_REASONS)[number];

// Kept as plain strings so historical documents with old reasons still render.
export const STOCK_COUNT_REASON_LABELS: Record<string, string> = {
  opname_mismatch: 'Selisih hitung',
  cashier_error: 'Salah input kasir',
  damaged: 'Barang rusak (lama)',
  supplier_return: 'Retur supplier (lama)',
};

const uuid = z.string().uuid('ID tidak valid');


export const stockCountRowSchema = z
  .object({
    productId: uuid,
    /** Existing batch being counted; null when the batch is found on the shelf. */
    batchId: uuid.nullable(),
    batchNumber: z.string().max(100).optional(),
    expiryDate: dateOnlySchema.optional(),
    /** Qty shown to the counter when the row was captured. Server rejects drift. */
    systemQty: z.number().int(),
    physicalQty: z.number().int().min(0, 'Jumlah fisik tidak boleh negatif'),
    reason: z.enum(STOCK_COUNT_REASONS).optional(),
    note: z.string().max(500).optional(),
  })
  .superRefine((row, ctx) => {
    if (row.batchId === null && row.systemQty !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Batch baru harus dimulai dari stok sistem 0',
        path: ['systemQty'],
      });
    }
    if (row.physicalQty !== row.systemQty && !row.reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Alasan wajib dipilih untuk baris yang berselisih',
        path: ['reason'],
      });
    }
  });

export const stockCountPayloadSchema = z
  .object({
    requestId: z.string().uuid('Permintaan tidak valid'),
    countedDate: dateOnlySchema.optional(),
    notes: z.string().max(1000).optional(),
    rows: z
      .array(stockCountRowSchema)
      .min(1, 'Isi minimal satu baris hasil hitung')
      .max(MAX_STOCK_COUNT_ROWS, `Maksimal ${MAX_STOCK_COUNT_ROWS} baris per opname`),
  })
  .superRefine((payload, ctx) => {
    const batchIds = new Set<string>();
    const newBatchProducts = new Set<string>();
    payload.rows.forEach((row, index) => {
      if (row.batchId) {
        if (batchIds.has(row.batchId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Batch yang sama dihitung lebih dari sekali',
            path: ['rows', index, 'batchId'],
          });
        }
        batchIds.add(row.batchId);
        return;
      }
      if (newBatchProducts.has(row.productId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Satu produk hanya boleh punya satu batch baru per opname',
          path: ['rows', index, 'batchId'],
        });
      }
      newBatchProducts.add(row.productId);
    });
  });

export type StockCountRow = z.infer<typeof stockCountRowSchema>;
export type StockCountPayload = z.infer<typeof stockCountPayloadSchema>;

/**
 * WIB calendar day as YYYYMMDD. Kept as an alias for existing stock-count callers.
 */
export const stockCountDateStamp = dateStampWIB;

/**
 * Builds a stock-count document number from its date and suffix.
 *
 * @param date - Count date.
 * @param suffix - Unique suffix.
 * @returns Formatted stock-count document number.
 */
export function makeDocumentNumber(date: Date, suffix: string): string {
  return makeDocNumber('OPN', date, suffix);
}

/** Midnight WIB for a YYYY-MM-DD count date. */
export const countedAtFromDate = dateFromInput;
