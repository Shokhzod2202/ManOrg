import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { withBase } from '../lib/base-path';
import { TelegramAccounts } from '../components/telegram-accounts';
import { LocaleRoot } from '../lib/i18n';
import { SessionProvider } from '../lib/session';
import { THEME_BOOT } from '../lib/theme';
import './globals.css';
import './themes.css';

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
};

// viewportFit cover: env(safe-area-inset-*) works, so the tab bar keeps its gap above the
// home indicator in the installed app (issue #52).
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
