import { describe, it, expect } from 'vitest';
import {
  getPageTitle,
  isChildPathActive,
  isPathActive,
  type NavRoute,
} from '../navPaths';

// Mirrors the real sidebar shape: one leaf, one collapsible reference parent,
// and settings whose parent href is a prefix of every child.
const routes: NavRoute[] = [
  { label: 'Kasir (POS)', href: '/pos' },
  { label: 'Produk', href: '/products' },
  {
    label: 'Referensi',
    children: [
      { label: 'Satuan', href: '/units' },
      { label: 'Merek', href: '/brands' },
    ],
  },
  {
    label: 'Mitra',
    children: [
      { label: 'Pelanggan', href: '/customers' },
      { label: 'Grup Pelanggan', href: '/customer-groups' },
    ],
  },
  {
    label: 'Inventaris',
    href: '/inventory',
    children: [
      { label: 'Ringkasan', href: '/inventory' },
      { label: 'Stok Opname', href: '/inventory/stock-count' },
    ],
  },
  {
    label: 'Pengaturan',
    href: '/settings',
    children: [
      { label: 'Cabang', href: '/settings/branches' },
      { label: 'Akun Kasir', href: '/account/users' },
    ],
  },
];

describe('isPathActive', () => {
  it('matches exact paths and real sub-paths only', () => {
    expect(isPathActive('/pos', '/pos')).toBe(true);
    expect(isPathActive('/pos/struk', '/pos')).toBe(true);
    expect(isPathActive('/pos-lama', '/pos')).toBe(false);
    expect(isPathActive(null, '/pos')).toBe(false);
  });

  it('keeps /account/users out of the POS route', () => {
    expect(isPathActive('/account/users', '/pos')).toBe(false);
  });
});

describe('isChildPathActive', () => {
  it('matches the parent href exactly for the overview child', () => {
    expect(isChildPathActive('/inventory', '/inventory', '/inventory')).toBe(true);
    expect(isChildPathActive('/inventory/stock-count', '/inventory', '/inventory')).toBe(false);
  });

  it('keeps normal sub-path matching for other children', () => {
    expect(isChildPathActive('/inventory/stock-count/extra', '/inventory/stock-count', '/inventory')).toBe(
      true,
    );
  });
});

describe('getPageTitle', () => {
  it('prefers the child label and keeps its parent for context', () => {
    expect(getPageTitle('/settings/branches', routes)).toBe('Pengaturan · Cabang');
    expect(getPageTitle('/account/users', routes)).toBe('Pengaturan · Akun Kasir');
    expect(getPageTitle('/units', routes)).toBe('Referensi · Satuan');
    expect(getPageTitle('/customers', routes)).toBe('Mitra · Pelanggan');
    expect(getPageTitle('/customer-groups', routes)).toBe('Mitra · Grup Pelanggan');
  });

  it('keeps overview and submenu titles distinct under a parent href', () => {
    expect(getPageTitle('/inventory', routes)).toBe('Inventaris · Ringkasan');
    expect(getPageTitle('/inventory/stock-count', routes)).toBe('Inventaris · Stok Opname');
  });

  it('falls back to the leaf, then to Beranda — never "Dashboard"', () => {
    expect(getPageTitle('/settings', routes)).toBe('Pengaturan');
    expect(getPageTitle('/products', routes)).toBe('Produk');
    expect(getPageTitle('/tidak-ada', routes)).toBe('Beranda');
    expect(getPageTitle(null, routes)).toBe('Beranda');
  });
});


