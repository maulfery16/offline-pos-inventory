import { z } from 'zod';

const nameSchema = z
  .string()
  .min(1, 'Nama grup wajib diisi')
  .max(100, 'Nama maksimal 100 karakter');

const discountSchema = z
  .number()
  .min(0, 'Potongan minimal 0')
  .max(100, 'Potongan maksimal 100')
  .refine((val) => Number(val.toFixed(2)) === val, 'Potongan maksimal 2 desimal');

const priceLevelSchema = z
  .number()
  .int('Level harga harus bilangan bulat')
  .min(1, 'Level harga minimal 1')
  .max(999, 'Level harga maksimal 999');

export const newCustomerGroupSchema = z.object({
  code: z
    .string()
    .min(1, 'Kode wajib diisi')
    .max(20, 'Kode maksimal 20 karakter')
    .regex(/^[A-Z0-9_]+$/, 'Kode hanya boleh huruf besar, angka, dan underscore'),
  name: nameSchema,
  discount: discountSchema,
  priceLevel: priceLevelSchema,
});

// Note: code is immutable after creation, not included in edit schema
export const editCustomerGroupSchema = z.object({
  name: nameSchema,
  discount: discountSchema,
  priceLevel: priceLevelSchema,
});

export type NewCustomerGroupInput = z.infer<typeof newCustomerGroupSchema>;
export type EditCustomerGroupInput = z.infer<typeof editCustomerGroupSchema>;
