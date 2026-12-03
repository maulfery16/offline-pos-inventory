import { describe, expect, it } from 'vitest';

import {
  MSG_CODE_EMPTY,
  MSG_CODE_FORMAT,
  MSG_CODE_MAX,
  MSG_DISCOUNT,
  MSG_NAME_EMPTY,
  MSG_PRICE_LEVEL,
  validateCustomerGroupDraft,
} from './validateDraft';

describe('validateCustomerGroupDraft (new mode)', () => {
  it('accepts a fully valid draft', () => {
    const result = validateCustomerGroupDraft('new', {
      code: 'GOLD',
      name: 'Pelanggan Gold',
      discount: '5.5',
      priceLevel: '2',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.values).toEqual({
        code: 'GOLD',
        name: 'Pelanggan Gold',
        discount: 5.5,
        priceLevel: 2,
      });
    }
  });

  it('empty code shows the required message', () => {
    const result = validateCustomerGroupDraft('new', {
      code: '',
      name: 'X',
      discount: '0',
      priceLevel: '1',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.code).toBe(MSG_CODE_EMPTY);
  });

  it('invalid code format shows the format message', () => {
    const result = validateCustomerGroupDraft('new', {
      code: 'GOLD-1',
      name: 'X',
      discount: '0',
      priceLevel: '1',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.code).toBe(MSG_CODE_FORMAT);
  });

  it('returns all field errors simultaneously for an empty draft (Req 3.9)', () => {
    const result = validateCustomerGroupDraft('new', {
      code: '',
      name: '',
      discount: '',
      priceLevel: '',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.code).toBe(MSG_CODE_EMPTY);
      expect(result.errors.name).toBe(MSG_NAME_EMPTY);
      expect(result.errors.discount).toBe(MSG_DISCOUNT);
      expect(result.errors.priceLevel).toBe(MSG_PRICE_LEVEL);
    }
  });

  it('discount above 100 shows the range message', () => {
    const result = validateCustomerGroupDraft('new', {
      code: 'GOLD',
      name: 'X',
      discount: '150',
      priceLevel: '1',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.discount).toBe(MSG_DISCOUNT);
  });

  it('negative discount shows the range message', () => {
    const result = validateCustomerGroupDraft('new', {
      code: 'GOLD',
      name: 'X',
      discount: '-1',
      priceLevel: '1',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.discount).toBe(MSG_DISCOUNT);
  });

  it('discount with more than two decimals shows the clear message', () => {
    const result = validateCustomerGroupDraft('new', {
      code: 'GOLD',
      name: 'X',
      discount: '1.234',
      priceLevel: '1',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.discount).toBe(MSG_DISCOUNT);
  });

  it('non-integer price level shows the integer message', () => {
    const result = validateCustomerGroupDraft('new', {
      code: 'GOLD',
      name: 'X',
      discount: '1',
      priceLevel: '2.5',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.priceLevel).toBe(MSG_PRICE_LEVEL);
  });

  it('price level above 999 shows the range message', () => {
    const result = validateCustomerGroupDraft('new', {
      code: 'GOLD',
      name: 'X',
      discount: '1',
      priceLevel: '1000',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.priceLevel).toBe(MSG_PRICE_LEVEL);
  });
});

describe('validateCustomerGroupDraft (edit mode)', () => {
  it('ignores code (immutable) and accepts valid edits', () => {
    const result = validateCustomerGroupDraft('edit', {
      code: 'ANY-OLD-CODE',
      name: 'Silver',
      discount: '2.50',
      priceLevel: '3',
    });
    expect(result.ok).toBe(true);
  });

  it('empty name and empty numerics report all errors at once', () => {
    const result = validateCustomerGroupDraft('edit', {
      code: 'GOLD',
      name: '',
      discount: '',
      priceLevel: '',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.code).toBeNull();
      expect(result.errors.name).toBe(MSG_NAME_EMPTY);
      expect(result.errors.discount).toBe(MSG_DISCOUNT);
      expect(result.errors.priceLevel).toBe(MSG_PRICE_LEVEL);
    }
  });
});
