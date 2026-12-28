import { z } from 'zod';

/**
 * Wilayah prefix rule: a lower level cannot exist without all upper levels.
 * Valid combos: all null, provinsi only, provinsi+kabupaten, provinsi+kab+kec, all four.
 */
export function regionPrefixRule(
  val: {
    provinceId?: string | null;
    regencyId?: string | null;
    districtId?: string | null;
    villageId?: string | null;
  },
  ctx: z.RefinementCtx,
) {
  if (val.regencyId && !val.provinceId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['regencyId'],
      message: 'Provinsi wajib diisi terlebih dahulu',
    });
  }
  if (val.districtId && !val.regencyId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['districtId'],
      message: 'Kabupaten/Kota wajib diisi terlebih dahulu',
    });
  }
  if (val.villageId && !val.districtId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['villageId'],
      message: 'Kecamatan wajib diisi terlebih dahulu',
    });
  }
}
