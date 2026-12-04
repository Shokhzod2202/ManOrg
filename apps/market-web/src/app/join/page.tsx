'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ErrorNote } from '../../components/ui';
import { post } from '../../lib/api';
import { useSession } from '../../lib/session';
import { useAction } from '../../lib/use-load';

/** Staff join a store or distributor from the link its admin shared; an admin approves them. */
function Join() {
  const params = useSearchParams();
  const { me, ready } = useSession();
  const [code, setCode] = useState(params.get('org') ?? '');
  const [sent, setSent] = useState(false);
  const act = useAction();
  if (!ready) return <div className="empty">Loading…</div>;
  return (
    <div className="auth">
      <div className="card form">
        <h2>Join your workplace</h2>
        {!me ? (
          <p>
            First <Link href={`/signup?next=join`}>create an account</Link> or{' '}
            <Link href="/login">sign in</Link>, then open this link again.
          </p>
        ) : sent ? (
          <p>Sent. An admin there approves you, and the workplace then shows in your account.</p>
        ) : (
          <>
            <label>
              Workplace code
              <input value={code} onChange={(e) => setCode(e.target.value.trim())} />
            </label>
            <ErrorNote error={act.error} />
            <button
              disabled={act.busy || !code}
              onClick={async () => {
                const ok = await act.run(() =>
                  post(`/organizations/${code}/applications`, undefined, { org: null }),
                );
                if (ok) setSent(true);
              }}
            >
              Ask to join
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function JoinPage() {
  return (
    <Suspense>
      <Join />
    </Suspense>
  );
}
