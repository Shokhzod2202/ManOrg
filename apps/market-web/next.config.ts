import type { NextConfig } from 'next';

/**
 * store.haydar.store: the store and distributor app (docs/store/README.md). It talks to the same
 * API as the Bakery app; the browser always calls its own origin and this server forwards /api/v1.
 */
const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:3001';

// Served under a path prefix when the Haydar apps share one domain (build time; unset = as today).
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || undefined;

const nextConfig: NextConfig = {
  basePath: BASE_PATH,
  reactStrictMode: true,
  transpilePackages: ['@manorg/contracts'],
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${API_ORIGIN}/api/v1/:path*` }];
  },
};

export default nextConfig;
