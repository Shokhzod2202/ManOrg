'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { AuthHead } from '../../components/auth-head';
import { ErrorNote } from '../../components/ui';
import { post } from '../../lib/api';
import { t } from '../../lib/i18n';
import { nextQuery, safeNext } from '../../lib/next-page';
import { useAction } from '../../lib/use-load';

/**
 * Decided 2026-12-09 (owner): until text-message codes come, a forgotten password is reset by the
 * existing email link (POST /auth/password-reset). The link opens the shared reset page.
 */
function Forgot() {
  const next = safeNext(useSearchParams().get('next'));
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      await post('/auth/password-reset', { email: email.trim() });
      setSent(true);
    });
  }

  return (
    <div className="auth">
      <form className="card form" onSubmit={submit}>
        <AuthHead />
        <h2>{t('Forgot your password?')}</h2>
        {sent ? (
          <div className="notice" data-testid="reset-sent">
            {t(
              'If an account uses this email, a link to choose a new password is on its way. It works for 30 minutes.',
            )}
          </div>
        ) : (
          <>
            <p className="muted small">{t('Enter your email and we will send you a link.')}</p>
            <label>
              {t('Email')}
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </label>
            <ErrorNote error={act.error} />
            <button disabled={act.busy}>{act.busy ? t('Sending…') : t('Send the link')}</button>
          </>
        )}
        <p className="muted small">
          <Link href={`/signin${nextQuery(next)}`}>{t('Back to sign in')}</Link>
        </p>
      </form>
    </div>
  );
}

export default function ForgotPage() {
  return (
    <Suspense>
      <Forgot />
    </Suspense>
  );
}
