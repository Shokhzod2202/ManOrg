import type { NextConfig } from 'next';
import path from 'node:path';

/** Where the web server forwards /api/v1 calls; the browser always calls its own origin. */
const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:3001';

// Served under a path prefix when the Haydar apps share one domain (build time; unset = as today).
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || undefined;

const nextConfig: NextConfig = {
  basePath: BASE_PATH,
  reactStrictMode: true,
  transpilePackages: ['@manorg/ui', '@manorg/contracts'],
  output: 'standalone',
  outputFileTracingRoot: path.resolve(process.cwd(), '../..'),
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${API_ORIGIN}/api/v1/:path*` }];
  },
};

export default nextConfig;
