/**
 * Pure comparator mirroring the API sort order used by useCustomerGroups:
 * price level ASC, then code ASC (lexicographic).
 */

export interface SortableCustomerGroup {
  priceLevel: number;
  code: string;
}

/**
 * Compares customer groups by price level ASC, then code ASC.
 *
 * @param a - First group.
 * @param b - Second group.
 * @returns Negative, zero, or positive sort order.
 */
export function compareCustomerGroups(
  a: SortableCustomerGroup,
  b: SortableCustomerGroup,
): number {
  if (a.priceLevel !== b.priceLevel) {
    return a.priceLevel - b.priceLevel;
  }
  return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
}

/**
 * Returns a new list sorted by price level and code using the API ordering.
 *
 * @param groups - Customer groups to sort.
 * @returns Sorted copy of the group list.
 */
export function sortCustomerGroups<T extends SortableCustomerGroup>(
  groups: readonly T[],
): T[] {
  return [...groups].sort(compareCustomerGroups);
}
