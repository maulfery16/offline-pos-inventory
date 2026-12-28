/**
 * Validation helper for allowed cash-rounding amounts.
 */

const roundMoney = (value: number) => Math.round(value * 100) / 100;

/** Valid rounding is only to the nearest Rp100, or zero when rounding is disabled. */
export function isValidRoundingAmount(gross: number, rounding: number): boolean {
  if (!Number.isFinite(gross) || !Number.isFinite(rounding) || gross <= 0) {
    return Math.abs(rounding) < 0.005;
  }
  const nearestHundred = roundMoney(Math.round(gross / 100) * 100 - gross);
  return Math.abs(rounding) < 0.005 || Math.abs(rounding - nearestHundred) < 0.005;
}
