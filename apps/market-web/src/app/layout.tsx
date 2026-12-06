import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { withBase } from '../lib/base-path';
import { SessionProvider } from '../lib/session';
import './globals.css';

export const metadata: Metadata = {
  title: 'Haydar Store · Halal stores and distributors',
  applicationName: 'Haydar Store',
  manifest: withBase('/manifest.webmanifest'),
  appleWebApp: { capable: true, title: 'Haydar Store', statusBarStyle: 'default' },
  icons: {
    icon: [
      { url: withBase('/favicon.ico'), sizes: '48x48' },
      { url: withBase('/icon-192.png'), sizes: '192x192', type: 'image/png' },
    ],
    apple: { url: withBase('/apple-touch-icon.png'), sizes: '180x180' },
  },
  description:
    'Order from halal distributors at your own price, keep stock and expiry dates in check, and run your store or warehouse in one place.',
  icons: { icon: '/logo.png' },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#f2f4f8' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
        />
      </head>
      <body>
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
