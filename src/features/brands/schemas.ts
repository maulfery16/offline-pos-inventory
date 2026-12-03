import { z } from 'zod';

export const newBrandSchema = z.object({
  name: z.string().min(1, 'Nama merek wajib diisi').max(100, 'Maks 100 karakter'),
  note: z.string().max(255, 'Maks 255 karakter').optional(),
});

export const editBrandSchema = z.object({
  name: z.string().min(1, 'Nama merek wajib diisi').max(100, 'Maks 100 karakter'),
  note: z.string().max(255, 'Maks 255 karakter').optional(),
});

export type NewBrandInput = z.infer<typeof newBrandSchema>;
export type EditBrandInput = z.infer<typeof editBrandSchema>;
