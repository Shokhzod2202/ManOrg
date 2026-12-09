'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { AuthHead } from '../../components/auth-head';
import { ErrorNote, FieldError } from '../../components/ui';
import { sessionCall } from '../../lib/api';
import { t } from '../../lib/i18n';
import { nextQuery, safeNext } from '../../lib/next-page';
import { useSession } from '../../lib/session';
import { useAction } from '../../lib/use-load';

/**
 * Decided 2026-12-09 (owner): a client signs up with name, email, password and a mobile number. The
 * number is required; confirming it by text message comes later.
 */
function SignUp() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const { me, ready, reloadMe } = useSession();
  const [form, setForm] = useState({ name: '', email: '', password: '', phone: '' });
  const act = useAction();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    if (ready && me) router.replace(next ?? '/app/scan');
  }, [ready, me, next, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      await sessionCall('sign-up', {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        phone: form.phone,
      });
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
        <label>
          {t('Email')}
          <input
            type="email"
            value={form.email}
            onChange={set('email')}
            required
            autoComplete="email"
            name="email"
          />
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
        <button disabled={act.busy} data-testid="sign-up">
          {act.busy ? t('Creating…') : t('Create account')}
        </button>
        <p className="muted small">
          {t('Already have an account?')}{' '}
          <Link href={`/signin${nextQuery(next)}`}>{t('Sign in')}</Link>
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
