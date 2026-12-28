import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const nextConfig = require('../../next.config.js') as {
  redirects: () => Promise<Array<{ source: string; destination: string; permanent: boolean }>>;
};

const legacyRoutes: Array<[string, string]> = [
  ['/masuk', '/login'],
  ['/kasir', '/pos'],
  ['/barang-masuk/riwayat', '/inbound/history'],
  ['/barang-masuk', '/inbound'],
  ['/inventaris/opname', '/inventory/stock-count'],
  ['/inventaris/barang-keluar', '/inventory/stock-out'],
  ['/inventaris/transfer', '/inventory/transfer'],
  ['/inventaris/saldo-awal', '/inventory/opening-stock'],
  ['/inventaris/kartu-stok', '/inventory/stock-card'],
  ['/inventaris/laporan', '/inventory/report'],
  ['/inventaris', '/inventory'],
  ['/kedaluwarsa', '/expiry'],
  ['/produk/tambah', '/products/new'],
  ['/produk/:id/edit', '/products/:id/edit'],
  ['/produk', '/products'],
  ['/merek', '/brands'],
  ['/jenis', '/categories'],
  ['/satuan', '/units'],
  ['/pelanggan/tambah', '/customers/new'],
  ['/pelanggan/:id/ubah', '/customers/:id/edit'],
  ['/pelanggan', '/customers'],
  ['/grup-pelanggan', '/customer-groups'],
  ['/pengaturan/cabang', '/settings/branches'],
  ['/pengaturan/perangkat', '/settings/devices'],
  ['/pengaturan/audit', '/settings/audit'],
  ['/pengaturan/info-toko', '/settings/store-info'],
  ['/pengaturan/kasir', '/account/users'],
  ['/pengaturan/pengguna', '/account/users'],
  ['/pengaturan', '/settings'],
  ['/akun/pengguna', '/account/users'],
  ['/akun/keamanan', '/account/security'],
  ['/akun', '/account'],
  ['/laporan-laba', '/reports/profit'],
  ['/laporan-kas', '/reports/cash'],
  ['/laporan-pembelian', '/reports/purchase'],
  ['/laporan-master', '/reports/master'],
  ['/laporan-harga-jual', '/reports/price-history'],
  ['/laporan-penjualan-item', '/reports/sales-by-item'],
  ['/riwayat-transaksi', '/reports/transactions'],
];

describe('legacy route redirects', () => {
  it('redirects every old Indonesian page path to its English path', async () => {
    const redirects = await nextConfig.redirects();

    for (const [source, destination] of legacyRoutes) {
      expect(redirects).toContainEqual({ source, destination, permanent: true });
    }
  });
});
