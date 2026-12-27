const DAY_MS = 24 * 60 * 60 * 1000;

/** WIB calendar date (YYYY-MM-DD) for a UTC-millis timestamp. */
export function wibDate(ms: number): string {
  return new Date(ms + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Default report range: last 7 calendar days (from = today − 6, to = today) in WIB. */
export function defaultReportRange(now: number = Date.now()): { from: string; to: string } {
  return { from: wibDate(now - 6 * DAY_MS), to: wibDate(now) };
}
