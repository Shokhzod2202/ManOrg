import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { ConfirmHost } from '../components/confirm';
import { InputHelpers } from '../components/input-helpers';
import { TelegramSetup } from '../components/telegram';
import { withBase } from '../lib/base-path';
import { LocaleRoot } from '../lib/i18n';
import { SessionProvider } from '../lib/session';
import { THEME_BOOT } from '../lib/theme';
import './globals.css';
import './themes.css';

export const metadata: Metadata = {
  title: 'Haydar · Organization Management',
  description: 'Shifts, output, tasks, orders and deliveries for your organization.',
  applicationName: 'HAYDAR SYSTEMS',
  manifest: withBase('/manifest.webmanifest'),
  appleWebApp: {
    capable: true,
    title: 'HAYDAR SYSTEMS',
    statusBarStyle: 'default',
  },
  icons: {
    icon: [
      { url: withBase('/favicon.ico'), sizes: '48x48' },
      { url: withBase('/icon-192.png'), sizes: '192x192', type: 'image/png' },
      { url: withBase('/icon-512.png'), sizes: '512x512', type: 'image/png' },
    ],
    apple: { url: withBase('/apple-touch-icon.png'), sizes: '180x180' },
  },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#f2f4f8' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script sets data-theme on <html> before React runs, so React must not complain.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        {/* Telegram Mini App bridge; outside Telegram it does nothing. */}
        <script src="https://telegram.org/js/telegram-web-app.js" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Montserrat:wght@600;700;800&family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
        />
      </head>
      <body>
        <InputHelpers />
        <TelegramSetup />
        <SessionProvider>
          <LocaleRoot>
            {children}
            <ConfirmHost />
          </LocaleRoot>
        </SessionProvider>
      </body>
    </html>
  );
}
