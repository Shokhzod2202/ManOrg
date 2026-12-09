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
    // Decided 2026-12-10 (owner): the Haydar Stores bag icon.
    icons: [
      { src: `${BASE}/store-icon-192.png`, sizes: '192x192', type: 'image/png' },
      { src: `${BASE}/store-icon-512.png`, sizes: '512x512', type: 'image/png' },
      { src: `${BASE}/store-icon-1024.png`, sizes: '1024x1024', type: 'image/png' },
    ],
  };
}
