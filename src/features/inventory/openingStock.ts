/**
 * Zod validation schemas for opening stock payloads.
 */

import { z } from 'zod';
import { dateOnlySchema } from './documents';

export const MAX_OPENING_ROWS = 500;

export const openingStockRowSchema = z.object({
  productId: z.string().uuid('Produk tidak valid'),
  qty: z.number().int().min(1, 'Qty minimal 1'),
  unitCost: z.number().min(0, 'HPP tidak boleh negatif').max(999_999_999.99, 'HPP terlalu besar'),
  batchNumber: z.string().max(100).optional(),
  expiryDate: dateOnlySchema.optional(),
  note: z.string().max(500).optional(),
});

export const openingStockPayloadSchema = z
  .object({
    requestId: z.string().uuid('Permintaan tidak valid'),
    stockDate: dateOnlySchema.optional(),
    notes: z.string().max(1000).optional(),
    rows: z
      .array(openingStockRowSchema)
      .min(1, 'Isi minimal satu baris')
      .max(MAX_OPENING_ROWS, `Maksimal ${MAX_OPENING_ROWS} baris`),
  })
  .superRefine((payload, ctx) => {
    const seen = new Set<string>();
    payload.rows.forEach((row, index) => {
      const key = `${row.productId}|${(row.batchNumber ?? '').trim().toLowerCase()}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Produk dan batch yang sama dipilih lebih dari sekali',
          path: ['rows', index, 'batchNumber'],
        });
      }
      seen.add(key);
    });
  });

export type OpeningStockPayload = z.infer<typeof openingStockPayloadSchema>;
