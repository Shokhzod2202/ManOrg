'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { AuthHead } from '../../components/auth-head';
import { ErrorNote, FieldError } from '../../components/ui';
import { ApiError, sessionCall } from '../../lib/api';
import { t } from '../../lib/i18n';
import { nextQuery, safeNext } from '../../lib/next-page';
import { useSession } from '../../lib/session';
import { rememberPhone } from '../../lib/start-shopping';
import { useAction } from '../../lib/use-load';

/**
 * Decided 2026-12-09 (owner): a client signs up with name, password and a mobile number (email is
 * optional since 2026-12-18). The
 * number is required; confirming it by text message comes later.
 */
function SignUp() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const { me, ready, reloadMe } = useSession();
  const [form, setForm] = useState({ name: '', email: '', password: '', phone: '' });
  const act = useAction();
  /** Decided 2026-12-10 (owner): the email belongs to a store or bakery account: sign in with it. */
  const [taken, setTaken] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    if (ready && me) router.replace(next ?? '/app/scan');
  }, [ready, me, next, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTaken(false);
    await act.run(async () => {
      try {
        await sessionCall('sign-up', {
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          phone: form.phone,
        });
      } catch (err) {
        if (err instanceof ApiError && err.code === 'EMAIL_TAKEN') {
          rememberPhone(form.phone);
          setTaken(true);
          return;
        }
        throw err;
      }
      await reloadMe();
      router.push(next ?? '/app/scan');
    });
  }

  return (
    <div className="auth">
      <form className="card form" onSubmit={submit}>
        <AuthHead />
        <h2>{t('Create your account')}</h2>
        <p className="muted small">
          {t('Scan what you buy, pay by transfer or coupon, and show the pass at the door.')}
        </p>
        <label>
          {t('Name')}
          <input
            value={form.name}
            onChange={set('name')}
            required
            autoComplete="name"
            name="name"
          />
          <FieldError fields={act.fields} name="name" />
        </label>
        <label>
          {t('Mobile number')}
          <input
            type="tel"
            inputMode="tel"
            value={form.phone}
            onChange={set('phone')}
            required
            autoComplete="tel"
            placeholder="010-1234-5678"
            name="phone"
          />
          <FieldError fields={act.fields} name="phone" />
        </label>
        {/* Decided 2026-12-18 (owner): email is optional; the mobile number signs in. */}
        <label>
          {t('Email (optional)')}
          <input
            type="email"
            value={form.email}
            onChange={set('email')}
            autoComplete="email"
            name="email"
            data-testid="sign-up-email"
          />
          <span className="muted small">
            {t('You sign in with your mobile number. Add an email to reset a forgotten password.')}
          </span>
          <FieldError fields={act.fields} name="email" />
        </label>
        <label>
          {t('Password')}
          <input
            type="password"
            value={form.password}
            onChange={set('password')}
            required
            minLength={8}
            autoComplete="new-password"
            name="password"
          />
          <span className="muted small">{t('At least 8 characters.')}</span>
          <FieldError fields={act.fields} name="password" />
        </label>
        <ErrorNote error={act.error} />
        {taken ? (
          <div className="notice" data-testid="email-taken">
            {t(
              'This email already has a HAYDAR account (a store or bakery account). Sign in with its password to start shopping with it.',
            )}{' '}
            <Link
              href={`/signin?email=${encodeURIComponent(form.email.trim())}${next ? `&next=${encodeURIComponent(next)}` : ''}`}
            >
              {t('Sign in with this account')}
            </Link>
          </div>
        ) : null}
        <button disabled={act.busy} data-testid="sign-up">
          {act.busy ? t('Creating…') : t('Create account')}
        </button>
        <p className="muted small">
          {t('Already have an account?')}{' '}
          <Link href={`/signin${nextQuery(next)}`}>{t('Sign in')}</Link>
        </p>
        <p className="muted small">
          <Link href="/privacy">{t('Privacy policy')}</Link>
        </p>
      </form>
    </div>
  );
}

export default function SignUpPage() {
  return (
    <Suspense>
      <SignUp />
    </Suspense>
  );
}
