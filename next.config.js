/** @type {import('next').NextConfig} */
const withPWA = require('next-pwa')({
  dest: 'public',
  disable: process.env.NODE_ENV === 'development',
  register: true,
  skipWaiting: true,
  fallbacks: {
    document: '/offline.html',
  },
  runtimeCaching: [
    {
      // Static assets — cache-first for long-lived Next.js bundles
      urlPattern: /^\/_next\/static\/.*/i,
      handler: 'CacheFirst',
      options: {
        cacheName: 'static-assets',
        expiration: {
          maxEntries: 200,
        },
      },
    },
    // API responses are deliberately not cached: they are tenant-specific and
    // authenticated. A URL-only cache would serve stale or other-tenant data
    // after logout or re-registration. Offline data lives in WatermelonDB.
  ],
});

const nextConfig = {
  reactStrictMode: true,
  experimental: {
    typedRoutes: false,
  },
};

module.exports = withPWA(nextConfig);
