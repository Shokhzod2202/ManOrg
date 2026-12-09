import type { MetadataRoute } from 'next';

const BASE = process.env.NEXT_PUBLIC_CLIENT_BASE_PATH ?? '';

/** Installable on the home screen (MANUAL: PWA manifest). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Haydar Store · Scan and pay',
    short_name: 'Haydar',
    description: 'Scan, pay and show your pass in Haydar stores.',
    start_url: `${BASE}/app/scan`,
    scope: `${BASE}/`,
    display: 'standalone',
    background_color: '#f2f4f8',
    theme_color: '#2456e6',
    icons: [{ src: `${BASE}/logo.png`, sizes: '1254x1254', type: 'image/png' }],
  };
}
