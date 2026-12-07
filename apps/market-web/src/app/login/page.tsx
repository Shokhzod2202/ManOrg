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
        <SiteBrand />
        <h2>Sign in</h2>
        <p className="muted small">The same account works here and in the Bakery app.</p>
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
        </label>
        <ErrorNote error={act.error} />
        <button disabled={act.busy}>{act.busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted small">
          New here? <Link href={`/signup${nextQuery(next)}`}>Create an account</Link>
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
