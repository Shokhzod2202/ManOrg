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
const ORIGIN = process.env.NEXT_PUBLIC_CLIENT_ORIGIN ?? 'https://haydar.store';
/** HayPay green, sampled from the mark. The page itself stays on its paper colour. */
const GREEN = '#006347';

export const metadata: Metadata = {
  metadataBase: new URL(ORIGIN),
  title: 'HayPay',
  applicationName: 'HayPay',
  description: 'Scan, pay and show your pass with HayPay.',
  icons: {
    icon: [
      { url: `${BASE}/favicon.svg`, type: 'image/svg+xml' },
      { url: `${BASE}/favicon-32.png`, sizes: '32x32', type: 'image/png' },
      { url: `${BASE}/favicon-16.png`, sizes: '16x16', type: 'image/png' },
      { url: `${BASE}/icon-192.png`, sizes: '192x192', type: 'image/png' },
    ],
    apple: `${BASE}/apple-touch-icon.png`,
  },
  // default, not black-translucent: an opaque status bar keeps the webview below it, the same
  // as the store app. black-translucent shifts the shell down by the status-bar height.
  appleWebApp: { capable: true, title: 'HayPay', statusBarStyle: 'default' },
  openGraph: {
    title: 'HayPay',
    description: 'Scan, pay and show your pass with HayPay. 하이페이',
    siteName: 'HayPay',
    type: 'website',
    images: [{ url: `${BASE}/og.png`, width: 1200, height: 630, alt: 'HayPay 하이페이' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'HayPay',
    description: 'Scan, pay and show your pass with HayPay. 하이페이',
    images: [`${BASE}/og.png`],
  },
};

// viewportFit cover: env(safe-area-inset-*) is the home indicator, so the tab bar can
// pad for it in Safari, the home-screen app and Telegram's in-app browser.
// themeColor is the HayPay green, the same as the manifest.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: GREEN,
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
