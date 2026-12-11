/**
 * Unit codes are unique per tenant case-insensitively. A local WatermelonDB
 * cache can keep stale duplicate rows (e.g. `pcs` and `PCS` after a DB reset),
 * so collapse them by normalized code — first row wins (input is sorted by code).
 */
export function dedupeUnitsByCode<T extends { code: string }>(units: T[]): T[] {
  const seen = new Set<string>();
  return units.filter((unit) => {
    const key = unit.code.trim().toUpperCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
