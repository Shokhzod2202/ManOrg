import type { MetadataRoute } from 'next';
import { withBase } from '../lib/base-path';

/** Home-screen name and icons when the site is added to a phone (decided 2026-11-25). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'HAYDAR SYSTEMS',
    short_name: 'HAYDAR SYSTEMS',
    description: 'Shifts, output, tasks, orders and deliveries for your organization.',
    // Under a path prefix the scope stays the whole origin, so moving between /bakery and /store
    // keeps the home-screen app in standalone mode.
    start_url: withBase('/'),
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#0b3a8c',
    icons: [
      { src: withBase('/icon-192.png'), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: withBase('/icon-512.png'), sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: withBase('/icon-512-maskable.png'),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
