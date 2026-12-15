import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AppViewport } from '../components/app-viewport';
import { TelegramHandoff } from '../components/install';
import { APP_VIEWPORT_BOOT } from '../lib/app-viewport';
import { LocaleRoot } from '../lib/i18n';
import { installHeadScript } from '../lib/install-script';
import { SessionProvider } from '../lib/session';
import './globals.css';
import './client.css';
import './install.css';

const BASE = process.env.NEXT_PUBLIC_CLIENT_BASE_PATH ?? '';

export const metadata: Metadata = {
  title: 'Haydar Store · Scan and pay',
  description:
    'Scan what you buy in a Haydar store, pay by transfer or coupon, and show your pass.',
  icons: {
    icon: [
      { url: `${BASE}/favicon-store.png`, sizes: '48x48', type: 'image/png' },
      { url: `${BASE}/store-icon-192.png`, sizes: '192x192', type: 'image/png' },
    ],
    apple: `${BASE}/store-icon-180.png`,
  },
  // default, not black-translucent: an opaque status bar keeps the webview below it, the same
  // as the store app. black-translucent shifts the shell down by the status-bar height.
  appleWebApp: { capable: true, title: 'Haydar', statusBarStyle: 'default' },
};

// viewportFit cover: env(safe-area-inset-*) is the home indicator, so the tab bar can
// pad for it in Safari, the home-screen app and Telegram's in-app browser.
// themeColor matches the manifest background (paper), same as the store app.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#f2f4f8',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Visible height before first paint (decided 2026-12-15). */}
        <script dangerouslySetInnerHTML={{ __html: APP_VIEWPORT_BOOT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
        />
        {/* Decided 2026-12-11 (owner): keeps the browser's install event for the Install button. */}
        <script dangerouslySetInnerHTML={{ __html: installHeadScript(BASE) }} />
      </head>
      <body>
        <AppViewport />
        <SessionProvider>
          <LocaleRoot>
            <TelegramHandoff />
            {children}
          </LocaleRoot>
        </SessionProvider>
      </body>
    </html>
  );
}
