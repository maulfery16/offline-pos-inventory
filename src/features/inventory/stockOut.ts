/**
 * Validation schemas and reason labels for stock-out documents.
 */

import { z } from 'zod';
import { dateOnlySchema } from './documents';

export const MAX_STOCK_OUT_ROWS = 500;

export const STOCK_OUT_REASONS = [
  'damaged',
  'expired',
  'return_supplier',
  'lost',
  'other',
] as const;

export type StockOutReason = (typeof STOCK_OUT_REASONS)[number];

export const STOCK_OUT_REASON_LABELS: Record<StockOutReason, string> = {
  damaged: 'Barang rusak',
  expired: 'Kedaluwarsa / dibuang',
  return_supplier: 'Retur supplier',
  lost: 'Hilang',
  other: 'Lainnya',
};

export const stockOutRowSchema = z.object({
  batchId: z.string().uuid('Batch tidak valid'),
  qty: z.number().int().min(1, 'Qty minimal 1'),
  note: z.string().max(500).optional(),
});

export const stockOutPayloadSchema = z
  .object({
    requestId: z.string().uuid('Permintaan tidak valid'),
    outDate: dateOnlySchema.optional(),
    reason: z.enum(STOCK_OUT_REASONS),
    supplierId: z.string().uuid('Supplier tidak valid').optional(),
    notes: z.string().max(1000).optional(),
    rows: z
      .array(stockOutRowSchema)
      .min(1, 'Isi minimal satu batch')
      .max(MAX_STOCK_OUT_ROWS, `Maksimal ${MAX_STOCK_OUT_ROWS} baris`),
  })
  .superRefine((payload, ctx) => {
    const seen = new Set<string>();
    payload.rows.forEach((row, index) => {
      if (seen.has(row.batchId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Batch yang sama dipilih lebih dari sekali',
          path: ['rows', index, 'batchId'],
        });
      }
      seen.add(row.batchId);
    });
  });

export type StockOutPayload = z.infer<typeof stockOutPayloadSchema>;
