import { roundMoney } from './currency';

/**
 * Selling price from a cost and a markup margin (iPos-style: margin is on cost).
 * @example sellingPriceFromMargin(17000, 15) => 19550
 */
export function sellingPriceFromMargin(cost: number, marginPercent: number): number {
  return roundMoney(cost * (1 + marginPercent / 100));
}

/**
 * Markup margin implied by a selling price and a cost.
 * Returns 0 when the cost is unknown (0).
 */
export function marginFromSellingPrice(price: number, cost: number): number {
  if (!cost || cost <= 0) return 0;
  return roundMoney((price / cost - 1) * 100);
}
