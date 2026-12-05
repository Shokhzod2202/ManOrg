'use client';
import { type FormEvent, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, patch, put } from '../../../lib/api';
import { shortDate, won } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';

interface Profile {
  name: string;
  typeLabel: string;
  address: string | null;
  phone: string | null;
  contactEmail: string | null;
  description: string | null;
  directoryListed: boolean;
  version: number;
}
interface Consent {
  channel: 'in_app' | 'push' | 'telegram';
  consented: boolean;
  nightOk: boolean;
}
interface Subscription {
  plan: { name: string; priceMonthly: number };
  status: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
}

function ProfileForm({ p, onSaved }: { p: Profile; onSaved: (p: Profile) => void }) {
  const { org } = useSession();
  const [f, setF] = useState({
    address: p.address ?? '',
    phone: p.phone ?? '',
    contactEmail: p.contactEmail ?? '',
    description: p.description ?? '',
    directoryListed: p.directoryListed,
  });
  const act = useAction();
  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      patch<Profile>(
        '/market/profile',
        {
          address: f.address || null,
          phone: f.phone || null,
          contactEmail: f.contactEmail || null,
          description: f.description || null,
          directoryListed: f.directoryListed,
        },
        { ifMatch: p.version },
      ),
    );
    if (r) onSaved(r);
  }
  return (
    <form className="card form" onSubmit={save}>
      <h3>
        {p.name} · {p.typeLabel}
      </h3>
      <div className="row">
        <label>
          Address
          <input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        </label>
        <label>
          Phone
          <input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </label>
        <label>
          Contact email
          <input
            type="email"
            value={f.contactEmail}
            onChange={(e) => setF({ ...f, contactEmail: e.target.value })}
          />
        </label>
      </div>
      <label>
        About
        <textarea
          rows={3}
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
      </label>
      {org?.organization.type === 'distributor' ? (
        <label className="check">
          <input
            type="checkbox"
            checked={f.directoryListed}
            onChange={(e) => setF({ ...f, directoryListed: e.target.checked })}
          />
          List us in the distributor directory so stores can find us
        </label>
      ) : null}
      <ErrorNote error={act.error} />
      <div className="row">
        <button disabled={act.busy}>Save</button>
      </div>
    </form>
  );
}

const CHANNEL: Record<Consent['channel'], string> = {
  in_app: 'In the app',
  push: 'Phone notifications',
  telegram: 'Telegram',
};

export default function Settings() {
  const profile = useLoad(() => get<Profile>('/market/profile'));
  const consents = useLoad(() =>
    get<{ items: Consent[] }>('/announcements/consents', { org: null }),
  );
  const sub = useLoad(() => get<Subscription>('/market/subscription'));
  const act = useAction();

  return (
    <div className="stack">
      <PageHead title="Settings" />
      <Loaded state={profile}>
        {(p) => <ProfileForm p={p} onSaved={(n) => profile.setData(n)} />}
      </Loaded>
      <div className="card">
        <h3>Plan</h3>
        <Loaded state={sub}>
          {(s) => (
            <p>
              <strong>{s.plan.name}</strong> · {won(s.plan.priceMonthly)} a month · {s.status}
              {s.trialEndsAt ? ` · trial ends ${shortDate(s.trialEndsAt)}` : ''}
              {s.currentPeriodEnd ? ` · paid until ${shortDate(s.currentPeriodEnd)}` : ''}
            </p>
          )}
        </Loaded>
      </div>
      <div className="card">
        <h3>Offers from Haydar</h3>
        <p className="muted small">
          Service notices always reach you. Advertising only comes where you allow it, is marked
          (광고), and never at night (21:00 to 08:00) unless you allow that too. You can stop it any
          time.
        </p>
        <ErrorNote error={act.error} />
        <Loaded state={consents}>
          {(d) => (
            <table>
              <tbody>
                {d.items.map((c) => (
                  <tr key={c.channel}>
                    <td>{CHANNEL[c.channel]}</td>
                    <td>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={c.consented}
                          onChange={async (e) => {
                            const r = await act.run(() =>
                              put<{ items: Consent[] }>(
                                '/announcements/consents',
                                { channel: c.channel, consented: e.target.checked },
                                { org: null },
                              ),
                            );
                            if (r) consents.setData(r);
                          }}
                        />
                        Allow ads
                      </label>
                    </td>
                    <td>
                      {c.channel !== 'in_app' ? (
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={c.nightOk}
                            disabled={!c.consented}
                            onChange={async (e) => {
                              const r = await act.run(() =>
                                put<{ items: Consent[] }>(
                                  '/announcements/consents',
                                  {
                                    channel: c.channel,
                                    consented: true,
                                    nightOk: e.target.checked,
                                  },
                                  { org: null },
                                ),
                              );
                              if (r) consents.setData(r);
                            }}
                          />
                          Also at night
                        </label>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Loaded>
      </div>
    </div>
  );
}
