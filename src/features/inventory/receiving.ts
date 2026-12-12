/** Feature: master-supplier — receiving unit conversion helpers */

/** Rupiah has 2 decimals; keep base cost consistent between UI preview and API write. */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Quantity received in a sales unit → quantity in the product's base unit. */
export function toBaseQuantity(qty: number, factor: number): number {
  return qty * factor;
}

/** Cost entered for one received unit → cost per base unit. */
export function toBaseUnitCost(unitCost: number, factor: number): number {
  return roundMoney(unitCost / factor);
}
