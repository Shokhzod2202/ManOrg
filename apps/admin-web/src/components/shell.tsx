'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type FormEvent, type ReactNode, useState } from 'react';
import { sessionCall } from '../lib/api';
import { useSession } from '../lib/session';
import { useAction } from '../lib/use-load';
import { ErrorNote } from './ui';
import { withBase } from '../lib/base-path';

const NAV: [string, [string, string][]][] = [
  ['Monitor', [['/', 'Overview']]],
  [
    'Directory',
    [
      ['/organizations', 'Organizations'],
      ['/users', 'Accounts'],
      ['/clients', 'Clients'],
    ],
  ],
  [
    'Business',
    [
      ['/plans', 'Plans'],
      ['/announcements', 'Announcements and ads'],
    ],
  ],
  ['Security', [['/access-log', 'Access log']]],
];

/** The Haydar logo with "HAYDAR SYSTEMS" over "System admin", as in the Bakery app. */
function Brand({ href }: { href?: string }) {
  const inner = (
    <>
      <img src={withBase('/logo.png')} alt="" />
      <span className="brand-text">
        <span className="brand-system">HAYDAR SYSTEMS</span>
        <span className="brand-org">System admin</span>
      </span>
    </>
  );
  return href ? (
    <Link href={href} className="brand" aria-label="Overview">
      {inner}
    </Link>
  ) : (
    <div className="brand">{inner}</div>
  );
}

function SignIn() {
  const { check } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const act = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      await sessionCall('login', { email, password });
      await check();
    });
  }
  return (
    <div className="auth">
      <form className="card form" onSubmit={submit}>
        <Brand />
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <ErrorNote error={act.error} />
        <button disabled={act.busy}>Sign in</button>
      </form>
    </div>
  );
}

/** Everything in the console needs a system admin; the API itself answers 404 to anyone else. */
export function Shell({ children }: { children: ReactNode }) {
  const { admin, notAdmin, ready, signOut } = useSession();
  const path = usePathname();
  if (!ready) return <div className="empty">Loading…</div>;
  if (notAdmin)
    return (
      <div className="auth">
        <div className="card stack">
          <h2>Not available</h2>
          <p className="muted">This account is not a system admin.</p>
          <button className="ghost" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </div>
    );
  if (!admin) return <SignIn />;
  return (
    <div className="shell">
      <aside className="side">
        <Brand href="/" />
        <nav className="nav">
          {NAV.map(([group, links]) => (
            <div key={group} className="nav-group">
              <div className="group">{group}</div>
              {links.map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  className={(href === '/' ? path === '/' : path.startsWith(href)) ? 'on' : ''}
                >
                  {label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="foot">
          <span>
            {admin.name} · {admin.role}
          </span>
          <span className="small" style={{ opacity: 0.7 }}>
            Everything you open is recorded in the access log.
          </span>
          <button className="link" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="content">{children}</main>
    </div>
  );
}
