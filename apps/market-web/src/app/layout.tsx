import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { withBase } from '../lib/base-path';
import { AppViewport } from '../components/app-viewport';
import { TelegramAccounts } from '../components/telegram-accounts';
import { APP_VIEWPORT_BOOT } from '../lib/app-viewport';
import { LocaleRoot } from '../lib/i18n';
import { SessionProvider } from '../lib/session';
import { THEME_BOOT } from '../lib/theme';
import './globals.css';
import './themes.css';

export const metadata: Metadata = {
  title: 'Haydar Store · Halal stores and distributors',
  applicationName: 'Haydar Store',
  manifest: withBase('/manifest.webmanifest'),
  // default, not black-translucent: an opaque status bar keeps the webview below it.
  // black-translucent lays the page under the status bar and, on iOS standalone, shifts
  // the whole shell down by that height so the tab bar runs off the bottom.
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
};

// viewportFit cover: env(safe-area-inset-*) is the home indicator in Safari, the
// home-screen app and Telegram's browser, so the tab bar can pad under its labels.
// themeColor matches the manifest and the page background (paper), same as the client app.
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
        {/* The chosen look applies before the first paint (decided 2026-12-08). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Fraunces:opsz,wght@9..144,600;9..144,700&display=swap"
        />
      </head>
      <body>
        <AppViewport />
        {/* The session stays mounted when the language changes; the screens re-render. */}
        <SessionProvider>
          <LocaleRoot>
            {children}
            {/* Decided 2026-12-13: which connected account to open in the Telegram Mini App. */}
            <TelegramAccounts />
          </LocaleRoot>
        </SessionProvider>
      </body>
    </html>
  );
}
