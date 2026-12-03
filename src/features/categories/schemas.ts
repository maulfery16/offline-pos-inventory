import { z } from 'zod';

export const newCategorySchema = z.object({
  name: z.string().min(1, 'Nama jenis wajib diisi').max(100, 'Maks 100 karakter'),
  note: z.string().max(255, 'Maks 255 karakter').optional(),
});

export const editCategorySchema = z.object({
  name: z.string().min(1, 'Nama jenis wajib diisi').max(100, 'Maks 100 karakter'),
  note: z.string().max(255, 'Maks 255 karakter').optional(),
});

export type NewCategoryInput = z.infer<typeof newCategorySchema>;
export type EditCategoryInput = z.infer<typeof editCategorySchema>;
