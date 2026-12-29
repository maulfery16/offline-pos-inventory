/** Shared sequential-code helpers for master data (`PL####`, `SP####`). */

/**
 * Parse numeric suffix from a code such as "PL0042" or "SP0007".
 * @returns numeric suffix or null if the pattern doesn't match
 */
export function parseCodeSuffix(code: string, prefix = 'PL'): number | null {
  const match = new RegExp(`^${prefix}(\\d{1,9})$`).exec(code);
  if (!match) return null;
  return parseInt(match[1], 10);
}

/**
 * Generate the next code from existing codes for a prefix.
 * Finds max numeric suffix, increments, zero-pads to 4 digits if ≤9999.
 * @example generateNextCode([]) → "PL0001"
 * @example generateNextCode(["PL9999"]) → "PL10000"
 * @example generateNextCode([], "SP") → "SP0001"
 */
export function generateNextCode(existingCodes: string[], prefix = 'PL'): string {
  let max = 0;
  for (const code of existingCodes) {
    const n = parseCodeSuffix(code, prefix);
    if (n !== null && n > max) {
      max = n;
    }
  }
  return nextCodeFromMax(max, prefix);
}

/** Formats the next code directly from the highest numeric suffix. */
export function nextCodeFromMax(maxSuffix: number, prefix = 'PL'): string {
  const next = maxSuffix + 1;
  const digits = next <= 9999 ? String(next).padStart(4, '0') : String(next);
  return prefix + digits;
}
