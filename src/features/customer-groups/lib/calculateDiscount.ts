/**
 * Pure discount calculation for POS integration (Requirement 9).
 *
 * The customer group `discount` field is a percentage (0.00–100.00).
 * The formula mirrors the canonical expected behavior:
 *
 *   discountedSubtotal = Math.round(subtotal * (1 - discount / 100))
 *   discountAmount    = subtotal - discountedSubtotal
 */

export interface DiscountResult {
  /** Subtotal after the discount is applied (rounded to whole rupiah). */
  discountedSubtotal: number;
  /** The absolute discount amount subtracted from the subtotal. */
  discountAmount: number;
}

/**
 * Applies a percentage customer-group discount and rounds the net subtotal to whole rupiah.
 *
 * @param subtotal - Pre-discount subtotal in rupiah.
 * @param discount - Discount percentage from 0 to 100.
 * @returns Rounded discounted subtotal and absolute discount amount.
 */
export function calculateDiscount(
  subtotal: number,
  discount: number,
): DiscountResult {
  const discountedSubtotal = Math.round(subtotal * (1 - discount / 100));
  const discountAmount = subtotal - discountedSubtotal;
  return { discountedSubtotal, discountAmount };
}
