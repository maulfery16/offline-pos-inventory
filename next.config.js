/**
 * Next.js configuration: legacy redirects, security headers, and runtime settings.
 */

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  typedRoutes: false,
  poweredByHeader: false,
  async redirects() {
    return [
      { source: '/masuk', destination: '/login', permanent: true },
      { source: '/kasir', destination: '/pos', permanent: true },
      { source: '/barang-masuk/riwayat', destination: '/inbound/history', permanent: true },
      { source: '/barang-masuk', destination: '/inbound', permanent: true },
      { source: '/inventaris/opname', destination: '/inventory/stock-count', permanent: true },
      { source: '/inventaris/barang-keluar', destination: '/inventory/stock-out', permanent: true },
      { source: '/inventaris/transfer', destination: '/inventory/transfer', permanent: true },
      { source: '/inventaris/saldo-awal', destination: '/inventory/opening-stock', permanent: true },
      { source: '/inventaris/kartu-stok', destination: '/inventory/stock-card', permanent: true },
      { source: '/inventaris/laporan', destination: '/inventory/report', permanent: true },
      { source: '/inventaris', destination: '/inventory', permanent: true },
      { source: '/kedaluwarsa', destination: '/expiry', permanent: true },
      { source: '/produk/tambah', destination: '/products/new', permanent: true },
      { source: '/produk/:id/edit', destination: '/products/:id/edit', permanent: true },
      { source: '/produk', destination: '/products', permanent: true },
      { source: '/merek', destination: '/brands', permanent: true },
      { source: '/jenis', destination: '/categories', permanent: true },
      { source: '/satuan', destination: '/units', permanent: true },
      { source: '/pelanggan/tambah', destination: '/customers/new', permanent: true },
      { source: '/pelanggan/:id/ubah', destination: '/customers/:id/edit', permanent: true },
      { source: '/pelanggan', destination: '/customers', permanent: true },
      { source: '/grup-pelanggan', destination: '/customer-groups', permanent: true },
      { source: '/pengaturan/cabang', destination: '/settings/branches', permanent: true },
      { source: '/pengaturan/perangkat', destination: '/settings/devices', permanent: true },
      { source: '/pengaturan/audit', destination: '/settings/audit', permanent: true },
      { source: '/pengaturan/info-toko', destination: '/settings/store-info', permanent: true },
      { source: '/pengaturan/kasir', destination: '/account/users', permanent: true },
      { source: '/pengaturan/pengguna', destination: '/account/users', permanent: true },
      { source: '/pengaturan', destination: '/settings', permanent: true },
      { source: '/akun/pengguna', destination: '/account/users', permanent: true },
      { source: '/akun/keamanan', destination: '/account/security', permanent: true },
      { source: '/akun', destination: '/account', permanent: true },
      { source: '/laporan-laba', destination: '/reports/profit', permanent: true },
      { source: '/laporan-kas', destination: '/reports/cash', permanent: true },
      { source: '/laporan-pembelian', destination: '/reports/purchase', permanent: true },
      { source: '/laporan-master', destination: '/reports/master', permanent: true },
      { source: '/laporan-harga-jual', destination: '/reports/price-history', permanent: true },
      { source: '/laporan-penjualan-item', destination: '/reports/sales-by-item', permanent: true },
      { source: '/riwayat-transaksi', destination: '/reports/transactions', permanent: true },
    ];
  },
  async headers() {
    const isDev = process.env.NODE_ENV === 'development';
    const csp = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-src 'self' blob: data:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join('; ');

    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
