/**
 * Parses shared report date-range query parameters in WIB.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** WIB calendar date (YYYY-MM-DD) for a UTC-millis timestamp. */
export function wibDate(ms: number): string {
  return new Date(ms + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Default report range: last 7 calendar days (from = today − 6, to = today) in WIB. */
export function defaultReportRange(now: number = Date.now()): { from: string; to: string } {
  return { from: wibDate(now - 6 * DAY_MS), to: wibDate(now) };
}

/**
 * Apply a date-input change. Returns null for an empty/invalid value so the
 * caller keeps the previous valid range; clamps the other bound when reversed.
 */
export function applyDateChange(
  current: { from: string; to: string },
  field: 'from' | 'to',
  value: string,
): { from: string; to: string } | null {
  if (!DATE_RE.test(value)) return null;
  if (field === 'from') {
    return { from: value, to: value > current.to ? value : current.to };
  }
  return { from: value < current.from ? value : current.from, to: value };
}
