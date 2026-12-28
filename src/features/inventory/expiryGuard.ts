/**
 * Expiry eligibility and blocking checks for products and inventory batches.
 */

import { ITEM_TYPE } from '@/shared/constants/itemType';

export interface ExpiryBatch {
  productId: string;
  expiryDate: Date | string | null;
  isBlocked: boolean;
  currentQty?: number;
}

export type ExpiryCheckResult =
  | { status: 'ok' }
  | { status: 'warning'; message: string }
  | { status: 'blocked'; message: string };

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Formats an instant as a YYYY-MM-DD calendar day in WIB, saturating out-of-range dates.
 *
 * @param date - Date to format.
 * @returns WIB date string or empty string for invalid input.
 */
export function wibDay(date: Date): string {
  const ms = date.getTime();
  if (!Number.isFinite(ms)) return '';
  // +07:00 can overflow JS's maximum Date; saturate to a far-future day.
  const shifted = ms + WIB_OFFSET_MS;
  return shifted > 8.64e15 ? '9999-12-31' : new Date(shifted).toISOString().slice(0, 10);
}

/**
 * Pure expiry check over batches supplied by the POS catalog.
 * No batches is allowed: checkout still rejects insufficient stock server-side.
 */
export function checkProductExpiry(
  productId: string,
  batches: readonly ExpiryBatch[],
  itemType?: string,
  now: Date = new Date(),
): ExpiryCheckResult {
  if (itemType === ITEM_TYPE.SRV || itemType === ITEM_TYPE.NON_INV) {
    return { status: 'ok' };
  }

  const productBatches = batches.filter(
    (batch) => batch.productId === productId && (batch.currentQty === undefined || batch.currentQty > 0),
  );
  if (productBatches.length === 0) {
    return { status: 'ok' };
  }

  const today = wibDay(now);
  const expiredBatches = productBatches.filter((batch) => {
    const expiryDate =
      typeof batch.expiryDate === 'string' ? new Date(batch.expiryDate) : batch.expiryDate;
    const isExpiredByDate =
      expiryDate != null &&
      (Number.isNaN(expiryDate.getTime()) || wibDay(expiryDate) < today);
    return isExpiredByDate || batch.isBlocked === true;
  });

  if (expiredBatches.length === productBatches.length) {
    return {
      status: 'blocked',
      message: 'Produk tidak dapat dijual — semua batch telah kedaluwarsa atau diblokir',
    };
  }
  if (expiredBatches.length > 0) {
    return {
      status: 'warning',
      message: 'Beberapa batch telah kedaluwarsa. FEFO otomatis diterapkan.',
    };
  }
  return { status: 'ok' };
}
