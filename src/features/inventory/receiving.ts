/**
 * Receipt cost allocation and unit-conversion helpers for inbound goods.
 */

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

export interface ReceiptCostLineInput {
  /** Paid quantity in the received unit. */
  qty: number;
  /** Free quantity in the received unit. */
  bonusQty: number;
  /** Purchase price per received unit. */
  unitCost: number;
  /** Discount for this line, in rupiah. */
  discount: number;
  /** Base units per received unit. */
  factor: number;
}

export interface ReceiptCostLineResult extends ReceiptCostLineInput {
  /** Paid + bonus quantity, in the received unit. */
  receivedQty: number;
  /** Paid + bonus quantity, in base units. */
  baseQty: number;
  /** qty × unitCost − discount. */
  lineNet: number;
  /** lineNet after the receipt-level discount/freight allocation. */
  allocatedNet: number;
  /** Net COGS per base unit. */
  baseUnitCost: number;
  /** Net COGS per received unit. */
  unitNetCost: number;
}

/**
 * Receipt costing: line discount first, then the receipt-level discount and
 * freight are spread proportionally over line net values. When every line is
 * free (lineNet 0), header costs are spread by base quantity instead.
 */
export function allocateReceiptCosts(
  lines: ReceiptCostLineInput[],
  headerDiscount: number,
  freight: number,
): {
  lines: ReceiptCostLineResult[];
  grossNet: number;
  headerNet: number;
  totalNet: number;
} {
  const received = lines.map((line) => ({
    ...line,
    receivedQty: line.qty + line.bonusQty,
    baseQty: (line.qty + line.bonusQty) * line.factor,
    lineNet: roundMoney(line.qty * line.unitCost - line.discount),
  }));

  const grossNet = roundMoney(received.reduce((sum, line) => sum + line.lineNet, 0));
  const headerNet = roundMoney(grossNet - headerDiscount + freight);
  const totalBaseQty = received.reduce((sum, line) => sum + line.baseQty, 0);

  const results = received.map((line) => {
    const allocatedNet =
      grossNet > 0
        ? roundMoney((line.lineNet / grossNet) * headerNet)
        : totalBaseQty > 0
          ? roundMoney((line.baseQty / totalBaseQty) * headerNet)
          : 0;

    return {
      ...line,
      allocatedNet,
      baseUnitCost: line.baseQty > 0 ? roundMoney(allocatedNet / line.baseQty) : 0,
      unitNetCost: line.receivedQty > 0 ? roundMoney(allocatedNet / line.receivedQty) : 0,
    };
  });

  return {
    lines: results,
    grossNet,
    headerNet,
    totalNet: roundMoney(results.reduce((sum, line) => sum + line.allocatedNet, 0)),
  };
}
