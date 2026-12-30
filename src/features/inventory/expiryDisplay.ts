/**
 * Shared WIB-calendar expiry day/status helpers so screen and exports agree.
 */
import { wibDay } from './expiryGuard';

export type ExpiryStatusKey =
  | 'blocked'
  | 'critical'
  | 'last_day'
  | 'priority'
  | 'attention'
  | 'normal'
  | 'unknown';

/** Extracts the date portion; leading YYYY-MM-DD is kept verbatim to avoid TZ shifts. */
export function expiryDateOnly(value: string): string | null {
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

/** Whole WIB calendar days from today (or passed instant/date) until expiry. */
export function expiryDaysLeft(
  expiryDate: string,
  now: Date | number | string = new Date(),
): number | null {
  const expiry = expiryDateOnly(expiryDate);
  if (!expiry) return null;
  const today =
    typeof now === 'string' ? expiryDateOnly(now) : wibDay(new Date(now));
  if (!today) return null;
  const expiryMs = Date.parse(`${expiry}T00:00:00Z`);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(expiryMs) || !Number.isFinite(todayMs)) return null;
  return Math.round((expiryMs - todayMs) / 86400000);
}

export function expiryStatus(
  isBlocked: boolean,
  days: number | null,
): { key: ExpiryStatusKey; label: string } {
  if (isBlocked) return { key: 'blocked', label: 'Diblokir' };
  if (days === null) return { key: 'unknown', label: 'Tidak diketahui' };
  if (days < 0) return { key: 'critical', label: 'Kritis' };
  if (days === 0) return { key: 'last_day', label: 'Hari terakhir' };
  if (days <= 7) return { key: 'priority', label: 'Prioritas' };
  if (days <= 30) return { key: 'attention', label: 'Perhatian' };
  return { key: 'normal', label: 'Normal' };
}
