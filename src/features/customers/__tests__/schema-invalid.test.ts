/** Feature: master-pelanggan, Task 4.4 */
import { describe, it, expect } from 'vitest';
import { customerSchema } from '../schemas';

const valid = {
  name: 'Budi Santoso',
  phone: '081234567890',
  customerGroupId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  discountType: 'PER_ITEM' as const,
};

describe('customerSchema — invalid inputs (Requirements 3.2, 3.4, 3.5, 3.7, 3.9, 3.11, 4.9)', () => {
  // ── Nama ──────────────────────────────────────────────────────────────────

  it('rejects name longer than 255 characters', () => {
    const result = customerSchema.safeParse({
      ...valid,
      name: 'A'.repeat(256),
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path[0] === 'name');
      expect(issue).toBeDefined();
      expect(issue!.message).toContain('255 karakter');
    }
  });

  it('rejects empty name', () => {
    const result = customerSchema.safeParse({ ...valid, name: '' });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path[0] === 'name');
      expect(issue).toBeDefined();
      expect(issue!.message).toContain('wajib diisi');
    }
  });

  // ── Phone ─────────────────────────────────────────────────────────────────

  it('rejects phone with 9 digits (too short)', () => {
    const result = customerSchema.safeParse({ ...valid, phone: '081234567' });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path[0] === 'phone');
      expect(issue).toBeDefined();
    }
  });

  it('rejects phone with 14 digits (too long)', () => {
    const result = customerSchema.safeParse({
      ...valid,
      phone: '0812345678901234',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path[0] === 'phone');
      expect(issue).toBeDefined();
    }
  });

  it('rejects phone with invalid prefix (09...)', () => {
    const result = customerSchema.safeParse({ ...valid, phone: '09123456789' });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path[0] === 'phone');
      expect(issue).toBeDefined();
    }
  });

  // ── Email ─────────────────────────────────────────────────────────────────

  it('rejects email with invalid format', () => {
    const result = customerSchema.safeParse({ ...valid, email: 'not-an-email' });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path[0] === 'email');
      expect(issue).toBeDefined();
    }
  });

  // ── Alamat ────────────────────────────────────────────────────────────────

  it('rejects address longer than 500 characters', () => {
    const result = customerSchema.safeParse({
      ...valid,
      address: 'A'.repeat(501),
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path[0] === 'address');
      expect(issue).toBeDefined();
      expect(issue!.message).toContain('500 karakter');
    }
  });

  // ── Wilayah prefix rule ───────────────────────────────────────────────────

  it('rejects kabupatenId without provinsiId', () => {
    const result = customerSchema.safeParse({
      ...valid,
      provinsiId: null,
      kabupatenId: '3201',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find(
        (i) => i.path[0] === 'kabupatenId',
      );
      expect(issue).toBeDefined();
    }
  });

  it('rejects kecamatanId without kabupatenId', () => {
    const result = customerSchema.safeParse({
      ...valid,
      provinsiId: '32',
      kabupatenId: null,
      kecamatanId: '320101',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find(
        (i) => i.path[0] === 'kecamatanId',
      );
      expect(issue).toBeDefined();
    }
  });

  it('rejects kelurahanId without kecamatanId', () => {
    const result = customerSchema.safeParse({
      ...valid,
      provinsiId: '32',
      kabupatenId: '3201',
      kecamatanId: null,
      kelurahanId: '3201010001',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find(
        (i) => i.path[0] === 'kelurahanId',
      );
      expect(issue).toBeDefined();
    }
  });

  // ── discountType ──────────────────────────────────────────────────────────

  it('rejects missing discountType', () => {
    const { discountType: _, ...withoutDiscount } = valid;
    const result = customerSchema.safeParse(withoutDiscount);
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find(
        (i) => i.path[0] === 'discountType',
      );
      expect(issue).toBeDefined();
      expect(issue!.message).toContain('wajib dipilih');
    }
  });

  // ── customerGroupId ───────────────────────────────────────────────────────

  it('rejects customerGroupId that is not a UUID', () => {
    const result = customerSchema.safeParse({
      ...valid,
      customerGroupId: 'not-a-uuid',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find(
        (i) => i.path[0] === 'customerGroupId',
      );
      expect(issue).toBeDefined();
    }
  });
});
