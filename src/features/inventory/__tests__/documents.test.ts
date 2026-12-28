import { describe, expect, it } from 'vitest';
import {
  dateFromInput,
  dateStampWIB,
  isDocumentBeforeReceipt,
  makeDocNumber,
  voidReasonSchema,
} from '.././documents';

describe('dateStampWIB', () => {
  it('uses the Jakarta calendar day, not UTC', () => {
    expect(dateStampWIB(new Date('2026-12-11T18:00:00.000Z'))).toBe('20261212');
  });
});

describe('makeDocNumber', () => {
  it('carries the prefix, count date, and suffix', () => {
    expect(makeDocNumber('OUT', new Date('2026-12-12T03:00:00.000Z'), 'a1b2c3')).toBe(
      'OUT-20261212-A1B2C3',
    );
  });
});

describe('isDocumentBeforeReceipt', () => {
  it('rejects a document dated before the batch was received', () => {
    expect(
      isDocumentBeforeReceipt(
        dateFromInput('2026-12-12'),
        new Date('2026-12-13T03:00:00+07:00'),
      ),
    ).toBe(true);
  });

  it('allows a document on the receipt day even when the receipt has a time', () => {
    expect(
      isDocumentBeforeReceipt(
        dateFromInput('2026-12-13'),
        new Date('2026-12-13T15:30:00+07:00'),
      ),
    ).toBe(false);
  });

  it('compares Jakarta days for a UTC timestamp near midnight', () => {
    // 18:00Z on Dec 12 is already Dec 13 in Jakarta.
    expect(
      isDocumentBeforeReceipt(
        dateFromInput('2026-12-12'),
        new Date('2026-12-12T18:00:00.000Z'),
      ),
    ).toBe(true);
  });
});

describe('voidReasonSchema', () => {
  it('requires a reason', () => {
    expect(voidReasonSchema.safeParse({ reason: '   ' }).success).toBe(false);
  });

  it('accepts a short reason', () => {
    expect(voidReasonSchema.safeParse({ reason: 'salah input' }).success).toBe(true);
  });
});
