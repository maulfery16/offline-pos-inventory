/** Feature: master-supplier — receiving unit conversion helpers */
import { roundMoney } from '@/shared/utils/currency';

export { roundMoney };

/** Quantity received in a sales unit → quantity in the product's base unit. */
export function toBaseQuantity(qty: number, factor: number): number {
  return qty * factor;
}

/** Cost entered for one received unit → cost per base unit. */
export function toBaseUnitCost(unitCost: number, factor: number): number {
  return roundMoney(unitCost / factor);
}
