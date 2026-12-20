'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { AuthHead } from '../../components/auth-head';
import { ErrorNote, FieldError } from '../../components/ui';
import { ApiError, post, sessionCall } from '../../lib/api';
import { t } from '../../lib/i18n';
import { nextQuery, safeNext } from '../../lib/next-page';
import { signInRequest } from '../../lib/sign-in-id';
import { useSession } from '../../lib/session';
import { forgetPhone, rememberedPhone } from '../../lib/start-shopping';
import { useAction } from '../../lib/use-load';

/**
 * Decided 2026-12-10 (owner): a store or bakery account shops with the same email and password.
 * Signed in, it only adds a mobile number; its store powers do not change.
 */
function StartShopping({
  onDone,
  onSignOut,
}: {
  onDone: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [phone, setPhone] = useState('');
  const act = useAction();
  useEffect(() => setPhone(rememberedPhone()), []);
  async function start() {
    const ok = await act.run(async () => {
      await post('/client/me/start-shopping', { phone });
      forgetPhone();
      return true;
    });
    if (ok) await onDone();
  }
  return (
    <div className="notice stack" data-testid="start-shopping">
      <b>{t('Start shopping with this account')}</b>
      <span className="small">
        {t(
          'This is your store or bakery account. Add your mobile number to shop in Haydar stores with the same email and password. Nothing changes in your store.',
        )}
      </span>
      <label>
        {t('Mobile number')}
        <input
          type="tel"
          inputMode="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="010-1234-5678"
          autoComplete="tel"
          data-testid="start-phone"
        />
        <FieldError fields={act.fields} name="phone" />
      </label>
      <ErrorNote error={act.error} />
      <div className="row between">
        <button
          type="button"
          disabled={act.busy || !phone.trim()}
          onClick={() => void start()}
          data-testid="start-shopping-go"
        >
          {act.busy ? t('Saving…') : t('Start shopping')}
        </button>
        <button type="button" className="link" onClick={onSignOut}>
          {t('Sign out')}
        </button>
      </div>
    </div>
  );
}

function SignIn() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const { me, ready, reloadMe, notClient, signOut } = useSession();
  const [email, setEmail] = useState(params.get('email') ?? '');
  const [password, setPassword] = useState('');
  const act = useAction();

  useEffect(() => {
    if (ready && me) router.replace(next ?? '/app/scan');
  }, [ready, me, next, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      const req = signInRequest(email, password);
      try {
        await sessionCall(req.action, req.body);
      } catch (err) {
        // One translated answer for a wrong number, email or password.
        if (err instanceof ApiError && err.status === 401) {
          throw new ApiError(
            401,
            err.code,
            t('The mobile number, email or password is incorrect.'),
          );
        }
        throw err;
      }
      const m = await reloadMe();
      if (m) router.push(next ?? '/app/scan');
    });
  }

  return (
    <div className="auth">
      <form className="card form" onSubmit={submit}>
        <AuthHead />
        <h2>{t('Sign in')}</h2>
        <p className="muted small">{t('Scan, pay and show your pass with HayPay.')}</p>
        {notClient ? (
          <StartShopping
            onDone={async () => {
              const m = await reloadMe();
              if (m) router.push(next ?? '/app/scan');
            }}
            onSignOut={() => void signOut()}
          />
        ) : null}
        {notClient ? null : (
          <>
            {/* Decided 2026-12-18 (owner): the mobile number or the email, in one field. */}
            <label>
              {t('Mobile number or email')}
              <input
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="010-1234-5678"
                name="username"
                data-testid="sign-in-id"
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
            {/* Decided 2026-12-15 (owner, guest mode): the app opens without an account too. */}
            <Link className="btn ghost" href={next ?? '/'} data-testid="look-around">
              {t('Look around without an account')}
            </Link>
          </>
        )}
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
