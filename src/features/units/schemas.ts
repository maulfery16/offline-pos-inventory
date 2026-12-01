import { z } from 'zod';

export const newUnitSchema = z.object({
  code: z.string().min(1, 'Kode satuan wajib diisi').max(50, 'Maks 50 karakter'),
  name: z.string().max(200, 'Maks 200 karakter').optional(),
});

export const editUnitSchema = z.object({
  code: z.string().min(1, 'Kode satuan wajib diisi').max(20, 'Maks 20 karakter'),
  name: z.string().max(100, 'Maks 100 karakter').optional(),
});

export type NewUnitInput = z.infer<typeof newUnitSchema>;
export type EditUnitInput = z.infer<typeof editUnitSchema>;
