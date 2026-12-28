/**
 * Validation schemas for stock-transfer payloads.
 */

import { z } from 'zod';
import { dateOnlySchema } from './documents';

export const MAX_TRANSFER_ROWS = 500;

export const stockTransferPayloadSchema = z
  .object({
    requestId: z.string().uuid('Permintaan tidak valid'),
    toBranchId: z.string().uuid('Cabang tujuan tidak valid'),
    transferDate: dateOnlySchema.optional(),
    notes: z.string().max(1000).optional(),
    rows: z
      .array(
        z.object({
          batchId: z.string().uuid('Batch tidak valid'),
          qty: z.number().int().min(1, 'Qty minimal 1'),
        }),
      )
      .min(1, 'Pilih minimal satu batch')
      .max(MAX_TRANSFER_ROWS, `Maksimal ${MAX_TRANSFER_ROWS} baris`),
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

export type StockTransferPayload = z.infer<typeof stockTransferPayloadSchema>;
