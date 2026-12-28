import { describe, it, expect } from 'vitest';
import { newSupplierSchema, supplierSchema } from '../schemas';

describe('supplierSchema', () => {
  it('accepts a name-only supplier (quick-add case)', () => {
    expect(supplierSchema.safeParse({ name: 'PT Sumber Makmur' }).success).toBe(true);
  });

  it('rejects an empty or whitespace-only name', () => {
    for (const name of ['', '   ']) {
      const result = supplierSchema.safeParse({ name });
      expect(result.success).toBe(false);
    }
  });

  it('accepts a landline number with spaces, plus, dashes and parentheses', () => {
    const result = supplierSchema.safeParse({
      name: 'CV Aneka',
      phone: '(021) 555-1234',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a phone containing letters', () => {
    const result = supplierSchema.safeParse({
      name: 'CV Aneka',
      phone: '0800-SUPPLIER',
    });
    expect(result.success).toBe(false);
  });

  it('rejects an invalid email', () => {
    const result = supplierSchema.safeParse({
      name: 'CV Aneka',
      email: 'not-an-email',
    });
    expect(result.success).toBe(false);
  });

  it('rejects a child wilayah without its parent', () => {
    const result = supplierSchema.safeParse({
      name: 'CV Aneka',
      regencyId: '3204',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(['regencyId']);
    }
  });

  it('accepts a full wilayah cascade', () => {
    const result = supplierSchema.safeParse({
      name: 'CV Aneka',
      provinceId: '32',
      regencyId: '3204',
      districtId: '320401',
      villageId: '3204010001',
    });
    expect(result.success).toBe(true);
  });
});

describe('newSupplierSchema', () => {
  it('accepts name only', () => {
    expect(newSupplierSchema.safeParse({ name: 'Toko Baru' }).success).toBe(true);
  });

  it('rejects an empty name', () => {
    expect(newSupplierSchema.safeParse({ name: '' }).success).toBe(false);
  });
});
