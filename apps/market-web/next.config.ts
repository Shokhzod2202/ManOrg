import type { NextConfig } from 'next';

/**
 * store.haydar.store: the store and distributor app (docs/store/README.md). It talks to the same
 * API as the Bakery app; the browser always calls its own origin and this server forwards /api/v1.
 */
const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:3001';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@manorg/contracts'],
  async rewrites() {
    return [
      { source: '/api/v1/:path*', destination: `${API_ORIGIN}/api/v1/:path*` },
      // Decided 2026-12-08 (owner): the MCP connector for ChatGPT and Claude is
      // https://haydar.store/mcp, and its sign-in is found under /.well-known (RFC 8414, 9728).
      { source: '/mcp', destination: `${API_ORIGIN}/api/v1/mcp` },
      {
        source: '/.well-known/:doc(oauth-authorization-server|openid-configuration)',
        destination: `${API_ORIGIN}/api/v1/.well-known/:doc`,
      },
      // Decided 2026-12-29 (owner): a store's QR poster opens the HayPay app when it is installed.
      {
        source: '/.well-known/:doc(apple-app-site-association|assetlinks.json)',
        destination: `${API_ORIGIN}/api/v1/.well-known/:doc`,
      },
      {
        source: '/.well-known/oauth-protected-resource',
        destination: `${API_ORIGIN}/api/v1/.well-known/oauth-protected-resource`,
      },
      {
        source: '/.well-known/oauth-protected-resource/mcp',
        destination: `${API_ORIGIN}/api/v1/.well-known/oauth-protected-resource/mcp`,
      },
    ];
  },
};

export default nextConfig;
