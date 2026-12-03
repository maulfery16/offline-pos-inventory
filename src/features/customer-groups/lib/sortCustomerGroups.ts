/**
 * Pure comparator mirroring the WatermelonDB query sort order in
 * useCustomerGroups: price_level ASC, then code ASC (lexicographic).
 */

export interface SortableCustomerGroup {
  priceLevel: number;
  code: string;
}

export function compareCustomerGroups(
  a: SortableCustomerGroup,
  b: SortableCustomerGroup,
): number {
  if (a.priceLevel !== b.priceLevel) {
    return a.priceLevel - b.priceLevel;
  }
  return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
}

export function sortCustomerGroups<T extends SortableCustomerGroup>(
  groups: readonly T[],
): T[] {
  return [...groups].sort(compareCustomerGroups);
}
