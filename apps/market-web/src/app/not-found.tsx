'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { SiteBrand } from '../components/top-bar';
import { t } from '../lib/i18n';

/**
 * Decided 2026-12-09 (owner report: a black 404 after Save on truck): a missing page looks like
 * the app, says which address was asked for, and offers Back and Today instead of a dead end.
 */
export default function NotFound() {
  const path = usePathname();
  const router = useRouter();
  useEffect(() => {
    console.warn('Page not found:', window.location.pathname + window.location.search);
  }, []);
  return (
    <div className="auth">
      <div className="card stack" data-testid="not-found">
        <SiteBrand />
        <h2>{t('This page is not here')}</h2>
        <p className="muted">
          {t('The address {path} does not open a page. Your saved work is safe.', { path })}
        </p>
        <div className="row">
          <button type="button" className="ghost" onClick={() => router.back()}>
            {t('Back')}
          </button>
          <Link className="btn" href="/app">
            {t('Go to Today')}
          </Link>
        </div>
      </div>
    </div>
  );
}
