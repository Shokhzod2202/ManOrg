'use client';
import Link from 'next/link';
import { Icon } from '../../../components/icons';
import { navFor } from '../../../lib/nav';
import { useSession } from '../../../lib/session';

/** Everything that is not a tab, grouped by job (decided 2026-12-06, store plan). */
export default function More() {
  const { org, me, signOut } = useSession();
  if (!org) return null;
  const nav = navFor(org.organization.type, org.role);
  return (
    <div className="stack">
      <h1 className="sr-only">More</h1>
      {nav.groups.map((g) => (
        <section key={g.name} className="stack" style={{ gap: 10 }}>
          <h2 className="group-name">{g.name}</h2>
          <div className="list">
            {g.items.map((i) =>
              i.later ? (
                <div key={i.href} className="list-row later" aria-disabled="true">
                  <span className="ico">
                    <Icon name={i.icon} />
                  </span>
                  <span className="grow">
                    <b>{i.label}</b>
                  </span>
                  <span className="pill grey">Later</span>
                </div>
              ) : (
                <Link key={i.href} href={i.href} className="list-row">
                  <span className="ico">
                    <Icon name={i.icon} />
                  </span>
                  <span className="grow">
                    <b>{i.label}</b>
                  </span>
                  <Icon name="right" size={20} />
                </Link>
              ),
            )}
          </div>
        </section>
      ))}
      <div className="list">
        <div className="list-row">
          <span className="grow">
            <b>{me?.name}</b>
            <span className="muted small">{me?.email}</span>
          </span>
          <button className="link" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
