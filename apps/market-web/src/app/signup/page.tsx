'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { FieldError, ErrorNote } from '../../components/ui';
import { post, sessionCall } from '../../lib/api';
import { useSession } from '../../lib/session';
import { useAction } from '../../lib/use-load';

type Kind = 'contractor' | 'distributor';

function SignUp() {
  const params = useSearchParams();
  const router = useRouter();
  const { me, reloadMe, chooseOrg } = useSession();
  const [kind, setKind] = useState<Kind>(
    params.get('type') === 'distributor' ? 'distributor' : 'contractor',
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      if (!me) await sessionCall('register', { name, email, password });
      const created = await post<{ organization: { id: string } }>(
        '/organizations',
        { name: orgName, type: kind },
        { org: null },
      );
      chooseOrg(created.organization.id);
      await reloadMe();
      router.push('/app');
    });
  }

  return (
    <div className="auth">
      <form className="card form" onSubmit={submit}>
        <Link
          href="/"
          className="brand"
          style={{ color: 'var(--green-deep)', textDecoration: 'none' }}
        >
          Haydar <span>Store</span>
        </Link>
        <h2>Create your account</h2>
        <div className="choice">
          <button
            type="button"
            className={kind === 'contractor' ? 'on' : ''}
            onClick={() => setKind('contractor')}
          >
            Store
            <span>I sell to shoppers and order from suppliers.</span>
          </button>
          <button
            type="button"
            className={kind === 'distributor' ? 'on' : ''}
            onClick={() => setKind('distributor')}
          >
            Distributor
            <span>I sell wholesale to stores.</span>
          </button>
        </div>
        {me ? (
          <p className="muted small">
            Signed in as {me.name}. The new {kind === 'distributor' ? 'distributor' : 'store'} joins
            your account.
          </p>
        ) : (
          <>
            <label>
              Your name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={80}
              />
              <FieldError fields={act.fields} name="name" />
            </label>
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <FieldError fields={act.fields} name="email" />
            </label>
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
              />
              <FieldError fields={act.fields} name="password" />
            </label>
          </>
        )}
        <label>
          {kind === 'distributor' ? 'Company name' : 'Store name'}
          <input
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            required
            maxLength={120}
          />
        </label>
        <ErrorNote error={act.error} />
        <button disabled={act.busy}>{act.busy ? 'Creating…' : 'Create account'}</button>
        <p className="muted small">
          Already have an account? <Link href="/login">Sign in</Link>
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
