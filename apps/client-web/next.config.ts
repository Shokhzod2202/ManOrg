import type { NextConfig } from 'next';

/**
 * haydar.store/client: the app for people who buy in a store with Handheld Checkout
 * (docs/client/MANUAL.md). It talks to the same API as the store app; the browser always calls its
 * own origin and this server forwards /api/v1.
 *
 * CLIENT_BASE_PATH is the path the app is served under: '' locally, '/client' in production. Pages
 * and links follow it through Next; fetch calls add it themselves (src/lib/base.ts).
 */
const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:3001';
const BASE_PATH = (process.env.CLIENT_BASE_PATH ?? '').replace(/\/$/, '');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  basePath: BASE_PATH || undefined,
  env: { NEXT_PUBLIC_CLIENT_BASE_PATH: BASE_PATH },
  // Decided 2026-12-11 (owner): the service worker is always read fresh, so a deploy reaches
  // installed apps at once.
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        ],
      },
    ];
  },
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${API_ORIGIN}/api/v1/:path*` }];
  },
};

export default nextConfig;
