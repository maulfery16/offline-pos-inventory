import { describe, it, expect } from 'vitest';
import { allocateReceiptCosts, roundMoney, toBaseQuantity, toBaseUnitCost } from '.././receiving';

describe('receiving unit conversion', () => {
  it('keeps base-unit quantity unchanged with factor 1', () => {
    expect(toBaseQuantity(5, 1)).toBe(5);
  });

  it('expands a carton of 24 into base units', () => {
    expect(toBaseQuantity(2, 24)).toBe(48);
  });

  it('converts a carton cost into base-unit cost', () => {
    expect(toBaseUnitCost(409500, 24)).toBe(17062.5);
  });

  it('rounds to 2 decimals', () => {
    expect(roundMoney(100 / 3)).toBe(33.33);
    expect(toBaseUnitCost(100, 3)).toBe(33.33);
  });

  it('does not change cost when receiving in the base unit', () => {
    expect(toBaseUnitCost(3500, 1)).toBe(3500);
  });
});

describe('allocateReceiptCosts', () => {
  it('keeps base and conversion line costs without header costs', () => {
    const result = allocateReceiptCosts(
      [
        { qty: 2, bonusQty: 0, unitCost: 409500, discount: 0, factor: 24 },
        { qty: 10, bonusQty: 0, unitCost: 3000, discount: 0, factor: 1 },
      ],
      0,
      0,
    );

    expect(result.grossNet).toBe(849000);
    expect(result.totalNet).toBe(849000);
    expect(result.lines[0].baseQty).toBe(48);
    expect(result.lines[0].baseUnitCost).toBe(17062.5);
    expect(result.lines[1].baseUnitCost).toBe(3000);
  });

  it('spreads a line discount and bonus over all received units', () => {
    const result = allocateReceiptCosts(
      [{ qty: 10, bonusQty: 2, unitCost: 1000, discount: 1000, factor: 1 }],
      0,
      0,
    );

    expect(result.lines[0].lineNet).toBe(9000);
    expect(result.lines[0].receivedQty).toBe(12);
    expect(result.lines[0].unitNetCost).toBe(750);
    expect(result.lines[0].baseUnitCost).toBe(750);
  });

  it('allocates header discount and freight proportionally', () => {
    const result = allocateReceiptCosts(
      [
        { qty: 10, bonusQty: 0, unitCost: 1000, discount: 0, factor: 1 },
        { qty: 5, bonusQty: 0, unitCost: 2000, discount: 0, factor: 1 },
      ],
      1000,
      500,
    );

    expect(result.headerNet).toBe(19500);
    expect(result.lines[0].allocatedNet).toBe(9750);
    expect(result.lines[1].allocatedNet).toBe(9750);
    expect(result.lines[0].baseUnitCost).toBe(975);
    expect(result.lines[1].baseUnitCost).toBe(1950);
  });

  it('spreads header costs by quantity when all lines are free', () => {
    const result = allocateReceiptCosts(
      [
        { qty: 1, bonusQty: 0, unitCost: 0, discount: 0, factor: 1 },
        { qty: 3, bonusQty: 0, unitCost: 0, discount: 0, factor: 1 },
      ],
      0,
      4000,
    );

    expect(result.totalNet).toBe(4000);
    expect(result.lines[0].allocatedNet).toBe(1000);
    expect(result.lines[1].allocatedNet).toBe(3000);
  });

  it('converts the net cost through the unit factor', () => {
    const result = allocateReceiptCosts(
      [{ qty: 10, bonusQty: 5, unitCost: 1000, discount: 0, factor: 2 }],
      0,
      0,
    );

    expect(result.lines[0].baseQty).toBe(30);
    expect(result.lines[0].baseUnitCost).toBe(333.33);
    expect(result.lines[0].unitNetCost).toBe(666.67);
  });
});
