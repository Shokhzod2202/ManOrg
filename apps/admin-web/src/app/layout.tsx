import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Shell } from '../components/shell';
import { SessionProvider } from '../lib/session';
import './globals.css';
import { withBase } from '../lib/base-path';

export const metadata: Metadata = {
  title: 'Haydar · System admin',
  robots: { index: false, follow: false },
  icons: { icon: withBase('/logo.png') },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
        />
      </head>
      <body>
        <SessionProvider>
          <Shell>{children}</Shell>
        </SessionProvider>
      </body>
    </html>
  );
}
