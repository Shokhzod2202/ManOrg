import type { MetadataRoute } from 'next';
import { withBase } from '../lib/base-path';

/** Page background. The client app's manifest and both viewport theme colors use this too. */
const PAPER = '#f2f4f8';

/** Home-screen name and icons for Haydar Store. The scope is the whole origin on purpose: under
 * haydar.store/store a link to /bakery stays inside the installed app (standalone on iOS).
 * display standalone with an opaque status bar (layout appleWebApp statusBarStyle default) so
 * iOS does not draw the page under the status bar and shift the shell off the bottom. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Haydar Store',
    short_name: 'Haydar Store',
    description: 'Halal stores and distributors: orders, stock, expiry dates and staff.',
    start_url: withBase('/'),
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    background_color: PAPER,
    theme_color: PAPER,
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
