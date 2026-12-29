/** Browser event used to trigger inventory refetches after stock-changing actions. */

export const INVENTORY_CHANGED_EVENT = 'inventory:changed';

/** Dispatches the browser event that tells inventory hooks to refresh. */
export function notifyInventoryChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(INVENTORY_CHANGED_EVENT));
}
