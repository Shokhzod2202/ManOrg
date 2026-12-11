'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { SignedInRedirect } from '../../components/signed-in-redirect';
import { ErrorNote } from '../../components/ui';
import { sessionCall } from '../../lib/api';
import { useSession } from '../../lib/session';
import { nextQuery, safeNext } from '../../lib/next-page';
import { useAction } from '../../lib/use-load';
import { SiteBrand } from '../../components/top-bar';
import { LanguagePicker, t } from '../../lib/i18n';

function Login() {
  const router = useRouter();
  // Decided 2026-12-07: from a join link, back to it after signing in.
  const next = safeNext(useSearchParams().get('next'));
  const { reloadMe } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      await sessionCall('login', { email, password });
      await reloadMe();
      router.push(next ?? '/app');
    });
  }

  return (
    <div className="auth">
      <SignedInRedirect to={next ?? '/app'} />
      <form className="card form" onSubmit={submit}>
        {/* Decided 2026-12-08: the language can be picked before signing in. */}
        <div className="row between">
          <SiteBrand />
          <LanguagePicker />
        </div>
        <h2>{t('Sign in')}</h2>
        <p className="muted small">{t('The same account works here and in the Bakery app.')}</p>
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
        <label>
          {t('Password')}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
        </label>
        <ErrorNote error={act.error} />
        <button disabled={act.busy}>{act.busy ? t('Signing in…') : t('Sign in')}</button>
        <p className="muted small">
          {t('New here?')} <Link href={`/signup${nextQuery(next)}`}>{t('Create an account')}</Link>
        </p>
        {/* Decided 2026-12-11 (owner): joining an existing organization starts here too. */}
        <p className="muted small">
          {t('Working for a store or distributor that already uses Haydar?')}{' '}
          <Link href="/signup?mode=join" data-testid="login-join">
            {t('Join an organization')}
          </Link>
        </p>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}
