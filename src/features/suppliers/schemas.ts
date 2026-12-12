/** Feature: master-supplier */
import { z } from 'zod';
import { wilayahPrefixRule } from '@/features/wilayah/schemas';

const phoneField = z
  .string()
  .trim()
  .max(30, 'Nomor telepon maksimal 30 karakter')
  .regex(/^[0-9+()\-\s]{6,30}$/, 'Format nomor telepon tidak valid')
  .optional()
  .or(z.literal(''))
  .nullable();

const emailField = z
  .string()
  .trim()
  .email('Format email tidak valid')
  .optional()
  .or(z.literal(''))
  .nullable();

const supplierFields = {
  name: z
    .string()
    .trim()
    .min(1, 'Nama wajib diisi')
    .max(255, 'Nama maksimal 255 karakter'),
  address: z.string().max(500, 'Alamat maksimal 500 karakter').optional().nullable(),
  phone: phoneField,
  email: emailField,
  provinsiId: z.string().optional().nullable(),
  kabupatenId: z.string().optional().nullable(),
  kecamatanId: z.string().optional().nullable(),
  kelurahanId: z.string().optional().nullable(),
};

export const supplierSchema = z.object(supplierFields).superRefine(wilayahPrefixRule);

export type SupplierInput = z.infer<typeof supplierSchema>;

// Partial schema for PATCH; `code` is stripped at the API layer.
export const supplierUpdateSchema = z
  .object(supplierFields)
  .partial()
  .superRefine(wilayahPrefixRule);

/** Quick-add from the barang-masuk supplier picker: name required, phone optional. */
export const newSupplierSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Nama supplier wajib diisi')
    .max(255, 'Nama maksimal 255 karakter'),
  phone: phoneField,
});
