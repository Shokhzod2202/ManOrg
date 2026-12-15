import type { MetadataRoute } from 'next';
import { catalogBasePath } from '../lib/catalog-og';

/** Page background. The client app's manifest and both viewport theme colors use this too. */
const PAPER = '#f2f4f8';

/**
 * Home-screen app for stores and distributors (the same app). display standalone with an
 * opaque status bar (layout appleWebApp statusBarStyle default) so iOS does not draw the
 * page under the status bar and shift the shell off the bottom of the screen.
 */
export default function manifest(): MetadataRoute.Manifest {
  const base = catalogBasePath();
  return {
    id: `${base}/`,
    name: 'Haydar Store',
    short_name: 'Haydar',
    description:
      'Order from halal distributors, keep stock and expiry dates, and run a store or warehouse.',
    start_url: `${base}/app`,
    scope: `${base}/`,
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    background_color: PAPER,
    theme_color: PAPER,
    icons: [{ src: `${base}/logo.png`, sizes: '1254x1254', type: 'image/png', purpose: 'any' }],
  };
}
