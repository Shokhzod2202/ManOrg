'use client';
import Link from 'next/link';
import { t } from '../lib/i18n';

export default function NotFound() {
  return (
    <div className="auth">
      <div className="card form">
        <h2>{t('This page does not exist.')}</h2>
        <Link href="/">{t('Go to the start')}</Link>
      </div>
    </div>
  );
}
