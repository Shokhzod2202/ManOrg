'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { AuthHead } from '../../components/auth-head';
import { ErrorNote } from '../../components/ui';
import { sessionCall } from '../../lib/api';
import { t } from '../../lib/i18n';
import { nextQuery, safeNext } from '../../lib/next-page';
import { useSession } from '../../lib/session';
import { useAction } from '../../lib/use-load';

function SignIn() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const { me, ready, reloadMe, notClient, signOut } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const act = useAction();

  useEffect(() => {
    if (ready && me) router.replace(next ?? '/app/scan');
  }, [ready, me, next, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      await sessionCall('login', { email: email.trim(), password });
      const m = await reloadMe();
      if (m) router.push(next ?? '/app/scan');
    });
  }

  return (
    <div className="auth">
      <form className="card form" onSubmit={submit}>
        <AuthHead />
        <h2>{t('Sign in')}</h2>
        <p className="muted small">{t('Scan, pay and show your pass in Haydar stores.')}</p>
        {notClient ? (
          <div className="notice error" data-testid="not-client">
            {t(
              'This is a store or bakery account. Shopping needs its own client account: sign out and create one.',
            )}{' '}
            <button type="button" className="link" onClick={() => void signOut()}>
              {t('Sign out')}
            </button>
          </div>
        ) : null}
        <label>
          {t('Email')}
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            name="email"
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
            name="password"
          />
        </label>
        <ErrorNote error={act.error} />
        <button disabled={act.busy} data-testid="sign-in">
          {act.busy ? t('Signing in…') : t('Sign in')}
        </button>
        <p className="muted small row between">
          <Link href={`/forgot${nextQuery(next)}`}>{t('Forgot password?')}</Link>
          <span>
            {t('New here?')}{' '}
            <Link href={`/signup${nextQuery(next)}`}>{t('Create an account')}</Link>
          </span>
        </p>
      </form>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense>
      <SignIn />
    </Suspense>
  );
}
