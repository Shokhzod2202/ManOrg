import type { MetadataRoute } from 'next';
import { withBase } from '../lib/base-path';

/** Home-screen name and icons for Haydar Store. The scope is the whole origin on purpose: under
 * haydar.store/store a link to /bakery stays inside the installed app (standalone on iOS). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Haydar Store',
    short_name: 'Haydar Store',
    description: 'Halal stores and distributors: orders, stock, expiry dates and staff.',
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
