import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { TelegramAccounts } from '../components/telegram-accounts';
import { LocaleRoot } from '../lib/i18n';
import { SessionProvider } from '../lib/session';
import { THEME_BOOT } from '../lib/theme';
import './globals.css';
import './themes.css';

export const metadata: Metadata = {
  title: 'Haydar Store · Halal stores and distributors',
  description:
    'Order from halal distributors at your own price, keep stock and expiry dates in check, and run your store or warehouse in one place.',
  icons: { icon: '/logo.png' },
};

// viewportFit cover: env(safe-area-inset-*) is the home indicator in Safari, the
// home-screen app and Telegram's browser, so the tab bar can pad under its labels.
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
