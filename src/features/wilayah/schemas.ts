import { z } from 'zod';

/**
 * Wilayah prefix rule: a lower level cannot exist without all upper levels.
 * Valid combos: all null, provinsi only, provinsi+kabupaten, provinsi+kab+kec, all four.
 */
export function wilayahPrefixRule(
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
