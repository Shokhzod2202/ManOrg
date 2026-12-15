import type { MetadataRoute } from 'next';

const BASE = process.env.NEXT_PUBLIC_CLIENT_BASE_PATH ?? '';

/** Installable on the home screen (MANUAL: PWA manifest). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // A fixed id, so a later change of start_url does not make the installed app a different one.
    id: `${BASE}/`,
    name: 'HayPay',
    short_name: 'HayPay',
    description: 'Scan, pay and show your pass with HayPay.',
    start_url: `${BASE}/app/scan`,
    scope: `${BASE}/`,
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    // HayPay green. The icon art is the rounded-square mark only; the wordmark is not on it.
    background_color: '#006347',
    theme_color: '#006347',
    prefer_related_applications: false,
    icons: [
      { src: `${BASE}/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${BASE}/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: `${BASE}/icon-maskable-512.png`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
