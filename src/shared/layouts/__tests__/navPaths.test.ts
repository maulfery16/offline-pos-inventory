import { describe, it, expect } from 'vitest';
import {
  formatSyncLabel,
  getPageTitle,
  isChildPathActive,
  isPathActive,
  type NavRoute,
} from '../navPaths';

// Mirrors the real sidebar shape: one leaf, one collapsible reference parent,
// and settings whose parent href is a prefix of every child.
const routes: NavRoute[] = [
  { label: 'Kasir (POS)', href: '/kasir' },
  { label: 'Produk', href: '/produk' },
  {
    label: 'Referensi',
    children: [
      { label: 'Satuan', href: '/satuan' },
      { label: 'Merek', href: '/merek' },
    ],
  },
  {
    label: 'Mitra',
    children: [
      { label: 'Pelanggan', href: '/pelanggan' },
      { label: 'Grup Pelanggan', href: '/grup-pelanggan' },
    ],
  },
  {
    label: 'Inventaris',
    href: '/inventaris',
    children: [
      { label: 'Ringkasan', href: '/inventaris' },
      { label: 'Stok Opname', href: '/inventaris/opname' },
    ],
  },
  {
    label: 'Pengaturan',
    href: '/pengaturan',
    children: [
      { label: 'Cabang', href: '/pengaturan/cabang' },
      { label: 'Akun Kasir', href: '/pengaturan/kasir' },
    ],
  },
];

describe('isPathActive', () => {
  it('matches exact paths and real sub-paths only', () => {
    expect(isPathActive('/kasir', '/kasir')).toBe(true);
    expect(isPathActive('/kasir/struk', '/kasir')).toBe(true);
    expect(isPathActive('/kasir-lama', '/kasir')).toBe(false);
    expect(isPathActive(null, '/kasir')).toBe(false);
  });

  it('keeps /pengaturan/kasir out of the POS route', () => {
    expect(isPathActive('/pengaturan/kasir', '/kasir')).toBe(false);
  });
});

describe('isChildPathActive', () => {
  it('matches the parent href exactly for the overview child', () => {
    expect(isChildPathActive('/inventaris', '/inventaris', '/inventaris')).toBe(true);
    expect(isChildPathActive('/inventaris/opname', '/inventaris', '/inventaris')).toBe(false);
  });

  it('keeps normal sub-path matching for other children', () => {
    expect(isChildPathActive('/inventaris/opname/extra', '/inventaris/opname', '/inventaris')).toBe(
      true,
    );
  });
});

describe('getPageTitle', () => {
  it('prefers the child label and keeps its parent for context', () => {
    expect(getPageTitle('/pengaturan/cabang', routes)).toBe('Pengaturan · Cabang');
    expect(getPageTitle('/pengaturan/kasir', routes)).toBe('Pengaturan · Akun Kasir');
    expect(getPageTitle('/satuan', routes)).toBe('Referensi · Satuan');
    expect(getPageTitle('/pelanggan', routes)).toBe('Mitra · Pelanggan');
    expect(getPageTitle('/grup-pelanggan', routes)).toBe('Mitra · Grup Pelanggan');
  });

  it('keeps overview and submenu titles distinct under a parent href', () => {
    expect(getPageTitle('/inventaris', routes)).toBe('Inventaris · Ringkasan');
    expect(getPageTitle('/inventaris/opname', routes)).toBe('Inventaris · Stok Opname');
  });

  it('falls back to the leaf, then to Beranda — never "Dashboard"', () => {
    expect(getPageTitle('/pengaturan', routes)).toBe('Pengaturan');
    expect(getPageTitle('/produk', routes)).toBe('Produk');
    expect(getPageTitle('/tidak-ada', routes)).toBe('Beranda');
    expect(getPageTitle(null, routes)).toBe('Beranda');
  });
});

describe('formatSyncLabel', () => {
  const now = new Date(2026, 11, 11, 14, 30).getTime();

  it('says baru saja within two minutes', () => {
    expect(formatSyncLabel(new Date(now - 60_000), now)).toBe('Tersinkron · baru saja');
  });

  it('keeps the time for today and names older days', () => {
    expect(formatSyncLabel(new Date(2026, 11, 11, 9, 14), now)).toBe('Tersinkron · 09.14');
    expect(formatSyncLabel(new Date(2026, 11, 10, 9, 14), now)).toBe('Tersinkron · kemarin 09.14');
    expect(formatSyncLabel(new Date(2026, 11, 8, 9, 14), now)).toBe('Tersinkron · 3 hari lalu');
  });
});
