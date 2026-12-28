/**
 * Parses profit-report date ranges in WIB.
 */

import { dateFromInput } from '@/features/inventory/documents';

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Report date range in WIB. Date-only inputs cover the full WIB calendar day;
 * full ISO timestamps keep their exact instant.
 */
export function parseProfitRange(
  fromParam: string | null,
  toParam: string | null,
): { fromDate: Date; toDate: Date } | null {
  if (!fromParam || !toParam) return null;

  const parseFrom = (value: string): Date | null => {
    if (DATE_ONLY_RE.test(value)) {
      const d = dateFromInput(value);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  };

  const fromDate = parseFrom(fromParam);
  let toDate: Date | null;
  if (DATE_ONLY_RE.test(toParam)) {
    const start = parseFrom(toParam);
    toDate = start ? new Date(start.getTime() + DAY_MS - 1) : null;
  } else {
    toDate = parseFrom(toParam);
  }

  if (!fromDate || !toDate || fromDate > toDate) return null;
  return { fromDate, toDate };
}
