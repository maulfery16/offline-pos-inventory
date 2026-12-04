/** Feature: master-pelanggan, Task 4.1 */
import { z } from 'zod';

// Wilayah prefix rule: lower level cannot exist without all upper levels
// Valid combos: all null, provinsi only, provinsi+kabupaten, provinsi+kab+kec, all four filled
function wilayahPrefixRule(
  val: {
    provinsiId?: string | null;
    kabupatenId?: string | null;
    kecamatanId?: string | null;
    kelurahanId?: string | null;
  },
  ctx: z.RefinementCtx,
) {
  if (val.kabupatenId && !val.provinsiId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['kabupatenId'],
      message: 'Provinsi wajib diisi terlebih dahulu',
    });
  }
  if (val.kecamatanId && !val.kabupatenId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['kecamatanId'],
      message: 'Kabupaten/Kota wajib diisi terlebih dahulu',
    });
  }
  if (val.kelurahanId && !val.kecamatanId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['kelurahanId'],
      message: 'Kecamatan wajib diisi terlebih dahulu',
    });
  }
}

export const customerSchema = z
  .object({
    name: z
      .string()
      .min(1, 'Nama wajib diisi')
      .max(255, 'Nama maksimal 255 karakter')
      .regex(
        /^[A-Za-z .,'\-]+$/,
        'Nama hanya boleh huruf, spasi, titik, koma, apostrof, tanda hubung',
      ),
    address: z
      .string()
      .max(500, 'Alamat maksimal 500 karakter')
      .optional()
      .nullable(),
    // 08\d{8,11} → total 10–13 chars; +62\d{8,11} → '+' not counted per req 3.8
    phone: z
      .string()
      .regex(
        /^(08\d{8,11}|\+62\d{8,11})$/,
        'No. Handphone harus 10–13 digit diawali 08 atau +62',
      ),
    email: z
      .string()
      .email('Format email tidak valid')
      .optional()
      .or(z.literal(''))
      .nullable(),
    provinsiId: z.string().optional().nullable(),
    kabupatenId: z.string().optional().nullable(),
    kecamatanId: z.string().optional().nullable(),
    kelurahanId: z.string().optional().nullable(),
    customerGroupId: z
      .string()
      .uuid('Format ID grup pelanggan tidak valid')
      .optional()
      .or(z.literal(''))
      .nullable(),
    discountType: z
      .enum(['PER_ITEM', 'PER_FAKTUR'], {
        invalid_type_error: 'Tipe potongan tidak valid',
      })
      .optional()
      .nullable(),
  })
  .superRefine(wilayahPrefixRule);

export type CustomerInput = z.infer<typeof customerSchema>;

// Partial schema for PATCH; `code` is stripped at the API layer.
// Defined on the base object (before superRefine) so .partial() is available.
export const customerUpdateSchema = z
  .object({
    name: z
      .string()
      .min(1, 'Nama wajib diisi')
      .max(255, 'Nama maksimal 255 karakter')
      .regex(
        /^[A-Za-z .,'\-]+$/,
        'Nama hanya boleh huruf, spasi, titik, koma, apostrof, tanda hubung',
      ),
    address: z.string().max(500, 'Alamat maksimal 500 karakter').optional().nullable(),
    phone: z
      .string()
      .regex(
        /^(08\d{8,11}|\+62\d{8,11})$/,
        'No. Handphone harus 10–13 digit diawali 08 atau +62',
      ),
    email: z
      .string()
      .email('Format email tidak valid')
      .optional()
      .or(z.literal(''))
      .nullable(),
    provinsiId: z.string().optional().nullable(),
    kabupatenId: z.string().optional().nullable(),
    kecamatanId: z.string().optional().nullable(),
    kelurahanId: z.string().optional().nullable(),
    customerGroupId: z
      .string()
      .uuid('Format ID grup pelanggan tidak valid')
      .optional()
      .or(z.literal(''))
      .nullable(),
    discountType: z
      .enum(['PER_ITEM', 'PER_FAKTUR'], {
        invalid_type_error: 'Tipe potongan tidak valid',
      })
      .optional()
      .nullable(),
  })
  .partial()
  .superRefine(wilayahPrefixRule);
