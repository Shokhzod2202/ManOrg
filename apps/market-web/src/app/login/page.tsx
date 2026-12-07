'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { SignedInRedirect } from '../../components/signed-in-redirect';
import { ErrorNote } from '../../components/ui';
import { sessionCall } from '../../lib/api';
import { useSession } from '../../lib/session';
import { useAction } from '../../lib/use-load';
import { SiteBrand } from '../../components/top-bar';

export default function Login() {
  const router = useRouter();
  const { reloadMe } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      await sessionCall('login', { email, password });
      await reloadMe();
      router.push('/app');
    });
  }

  return (
    <div className="auth">
      <SignedInRedirect />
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
          New here? <Link href="/signup">Create an account</Link>
        </p>
      </form>
    </div>
  );
}
