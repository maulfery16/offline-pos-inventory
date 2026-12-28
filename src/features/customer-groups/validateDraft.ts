/**
 * Client-side draft validation and error mapping for customer-group inline editing.
 */

import {
  editCustomerGroupSchema,
  newCustomerGroupSchema,
} from './schemas';

export type DraftField = 'code' | 'name' | 'discount' | 'priceLevel';

export interface DraftFieldErrors {
  code: string | null;
  name: string | null;
  discount: string | null;
  priceLevel: string | null;
}

// Inline error messages (Req 3.5–3.8, 3.13)
export const MSG_CODE_EMPTY =
  'Kode wajib diisi (maks 20 karakter alfanumerik/underscore)';
export const MSG_CODE_FORMAT =
  'Kode hanya boleh huruf besar, angka, dan underscore';
export const MSG_CODE_MAX = 'Kode maksimal 20 karakter';
export const MSG_NAME_EMPTY = 'Nama grup wajib diisi';
export const MSG_NAME_MAX = 'Nama maksimal 100 karakter';
export const MSG_DISCOUNT = 'Potongan harus antara 0 dan 100';
export const MSG_PRICE_LEVEL = 'Level harga harus bilangan bulat 1–999';
export const MSG_CODE_DUPLICATE = 'Kode sudah digunakan';

export interface DraftValues {
  code?: string;
  name: string;
  discount: number;
  priceLevel: number;
}

const noErrors: DraftFieldErrors = {
  code: null,
  name: null,
  discount: null,
  priceLevel: null,
};

/**
 * Validate the inline-row draft strings against the Zod schemas, collecting
 * ALL field errors simultaneously (Req 3.4–3.10). Returns the parsed values on
 * success, or per-field error messages on failure. Code is immutable in edit
 * mode, so it is only validated for new rows.
 */
export function validateCustomerGroupDraft(
  mode: 'new' | 'edit',
  draft: { code: string; name: string; discount: string; priceLevel: string },
): { ok: true; values: DraftValues } | { ok: false; errors: DraftFieldErrors } {
  const code = draft.code.trim();
  const name = draft.name.trim();

  // Empty / non-numeric numeric fields are invalid before Zod (Req 3.4)
  const discountEmpty = draft.discount.trim() === '';
  const priceLevelEmpty = draft.priceLevel.trim() === '';
  const discount = discountEmpty ? NaN : Number(draft.discount);
  const priceLevel = priceLevelEmpty ? NaN : Number(draft.priceLevel);
  const discountInvalid = discountEmpty || !Number.isFinite(discount);
  const priceLevelInvalid = priceLevelEmpty || !Number.isFinite(priceLevel);

  const input =
    mode === 'new'
      ? { code, name, discount, priceLevel }
      : { name, discount, priceLevel };

  const parsed =
    mode === 'new'
      ? newCustomerGroupSchema.safeParse(input)
      : editCustomerGroupSchema.safeParse(input);

  if (parsed.success && !discountInvalid && !priceLevelInvalid) {
    const values: DraftValues =
      mode === 'new'
        ? { code, name, discount, priceLevel }
        : { name, discount, priceLevel };
    return { ok: true, values };
  }

  const errors: DraftFieldErrors = { ...noErrors };

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path[0];
      if (path === 'code' && !errors.code) {
        errors.code =
          code === ''
            ? MSG_CODE_EMPTY
            : /20 karakter/.test(issue.message)
              ? MSG_CODE_MAX
              : MSG_CODE_FORMAT;
      } else if (path === 'name' && !errors.name) {
        errors.name =
          name === '' ? MSG_NAME_EMPTY
          : /100 karakter/.test(issue.message) ? MSG_NAME_MAX
          : issue.message;
      } else if (path === 'discount' && !errors.discount) {
        // Range, non-numeric, and >2 decimals map to one clear message (Req 3.7)
        errors.discount = MSG_DISCOUNT;
      } else if (path === 'priceLevel' && !errors.priceLevel) {
        errors.priceLevel = MSG_PRICE_LEVEL;
      }
    }
  }

  if (discountInvalid) errors.discount = MSG_DISCOUNT;
  if (priceLevelInvalid) errors.priceLevel = MSG_PRICE_LEVEL;

  return { ok: false, errors };
}
