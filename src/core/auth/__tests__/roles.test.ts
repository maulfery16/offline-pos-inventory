import { describe, expect, it } from 'vitest';
import { hasAllowedRole } from '../roles';

describe('hasAllowedRole', () => {
  it('lets cashier and admin access POS while owner is a superset of admin', () => {
    expect(hasAllowedRole('kasir', ['kasir', 'admin'])).toBe(true);
    expect(hasAllowedRole('admin', ['kasir', 'admin'])).toBe(true);
    expect(hasAllowedRole('owner', ['kasir', 'admin'])).toBe(true);
    expect(hasAllowedRole('owner', ['admin'])).toBe(true);
  });

  it('denies roles outside the allowed list', () => {
    expect(hasAllowedRole('owner', ['kasir'])).toBe(false);
    expect(hasAllowedRole('kasir', ['admin', 'owner'])).toBe(false);
    expect(hasAllowedRole(null, ['admin'])).toBe(false);
    expect(hasAllowedRole('admin', undefined)).toBe(true);
  });
});
