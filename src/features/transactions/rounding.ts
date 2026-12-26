const roundMoney = (value: number) => Math.round(value * 100) / 100;

/** Pembulatan yang sah hanya Rp100 terdekat, atau nol saat pembulatan tidak dipakai. */
export function isValidRoundingAmount(gross: number, rounding: number): boolean {
  if (!Number.isFinite(gross) || !Number.isFinite(rounding) || gross <= 0) {
    return Math.abs(rounding) < 0.005;
  }
  const nearestHundred = roundMoney(Math.round(gross / 100) * 100 - gross);
  return Math.abs(rounding) < 0.005 || Math.abs(rounding - nearestHundred) < 0.005;
}
