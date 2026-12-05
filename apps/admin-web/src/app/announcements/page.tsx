'use client';
import { type FormEvent, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../components/ui';
import { get, patch, post } from '../../lib/api';
import { shortDate } from '../../lib/format';
import { TYPE_LABEL } from '../../lib/session';
import { useAction, useLoad } from '../../lib/use-load';

interface Announcement {
  id: string;
  kind: 'notice' | 'ad';
  title: string;
  label: string | null;
  body: string;
  linkUrl: string | null;
  audience: { orgTypes?: string[]; roles?: string[]; ownersOnly?: boolean };
  channels: string[];
  status: 'draft' | 'published' | 'withdrawn';
  startsAt: string;
  endsAt: string | null;
  sentAt: string | null;
  version: number;
}
interface Stats {
  seen: number;
  clicked: number;
  dismissed: number;
  messagesSent: number;
}

function StatsLine({ id }: { id: string }) {
  const s = useLoad(
    () => get<Stats>(`/platform-admin/announcements/${id}/stats`, { org: null }),
    [id],
  );
  if (!s.data) return null;
  return (
    <span className="muted small">
      Seen {s.data.seen} · clicked {s.data.clicked} · dismissed {s.data.dismissed} · messages sent{' '}
      {s.data.messagesSent}
    </span>
  );
}

function audienceText(a: Announcement['audience']) {
  const parts = [
    a.orgTypes?.length ? a.orgTypes.map((t) => TYPE_LABEL[t] ?? t).join(', ') : 'Everyone',
    a.ownersOnly ? 'owners only' : a.roles?.length ? `${a.roles.join(', ')} only` : null,
  ];
  return parts.filter(Boolean).join(' · ');
}

export default function Announcements() {
  const state = useLoad(() =>
    get<{ items: Announcement[] }>('/platform-admin/announcements?limit=100', { org: null }),
  );
  const [f, setF] = useState({
    kind: 'notice' as 'notice' | 'ad',
    title: '',
    body: '',
    linkUrl: '',
    orgTypes: [] as string[],
    ownersOnly: false,
    push: false,
    telegram: false,
    endsAt: '',
  });
  const act = useAction();

  async function create(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(() =>
      post(
        '/platform-admin/announcements',
        {
          kind: f.kind,
          title: f.title,
          body: f.body,
          linkUrl: f.linkUrl || null,
          audience: {
            ...(f.orgTypes.length ? { orgTypes: f.orgTypes } : {}),
            ...(f.ownersOnly ? { ownersOnly: true } : {}),
          },
          channels: ['in_app', ...(f.push ? ['push'] : []), ...(f.telegram ? ['telegram'] : [])],
          endsAt: f.endsAt ? new Date(`${f.endsAt}T23:59:00+09:00`).toISOString() : null,
        },
        { org: null },
      ),
    );
    if (ok) {
      setF({ ...f, title: '', body: '', linkUrl: '' });
      void state.reload();
    }
  }

  const setStatus = (a: Announcement, status: Announcement['status']) =>
    void act
      .run(() =>
        patch(
          `/platform-admin/announcements/${a.id}`,
          { status },
          { org: null, ifMatch: a.version },
        ),
      )
      .then(() => state.reload());

  return (
    <div className="stack">
      <PageHead
        title="Announcements and ads"
        sub="Notices reach everyone in the audience. Ads go only to people who allowed them, carry (광고), and wait for daytime (08:00 to 21:00)."
      />
      <form className="card form" onSubmit={create}>
        <div className="tabs">
          <button
            type="button"
            className={f.kind === 'notice' ? 'on' : ''}
            onClick={() => setF({ ...f, kind: 'notice' })}
          >
            Notice
          </button>
          <button
            type="button"
            className={f.kind === 'ad' ? 'on' : ''}
            onClick={() => setF({ ...f, kind: 'ad' })}
          >
            Ad
          </button>
        </div>
        <label>
          Title
          <input
            value={f.title}
            onChange={(e) => setF({ ...f, title: e.target.value })}
            required
            maxLength={120}
          />
        </label>
        <label>
          Message
          <textarea
            rows={3}
            value={f.body}
            onChange={(e) => setF({ ...f, body: e.target.value })}
            required
            maxLength={2000}
          />
        </label>
        <div className="row">
          <label style={{ flex: 2 }}>
            Link (https, optional)
            <input
              value={f.linkUrl}
              onChange={(e) => setF({ ...f, linkUrl: e.target.value })}
              placeholder="https://"
            />
          </label>
          <label style={{ flex: 1 }}>
            Show until
            <input
              type="date"
              value={f.endsAt}
              onChange={(e) => setF({ ...f, endsAt: e.target.value })}
            />
          </label>
        </div>
        <div className="row">
          <strong className="small">Who</strong>
          {Object.entries(TYPE_LABEL).map(([k, v]) => (
            <label key={k} className="check">
              <input
                type="checkbox"
                checked={f.orgTypes.includes(k)}
                onChange={(e) =>
                  setF({
                    ...f,
                    orgTypes: e.target.checked
                      ? [...f.orgTypes, k]
                      : f.orgTypes.filter((x) => x !== k),
                  })
                }
              />
              {v}s
            </label>
          ))}
          <label className="check">
            <input
              type="checkbox"
              checked={f.ownersOnly}
              onChange={(e) => setF({ ...f, ownersOnly: e.target.checked })}
            />
            Owners only
          </label>
          <span className="muted small">(none ticked: everyone)</span>
        </div>
        <div className="row">
          <strong className="small">Also send</strong>
          <label className="check">
            <input
              type="checkbox"
              checked={f.push}
              onChange={(e) => setF({ ...f, push: e.target.checked })}
            />
            Phone notification
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={f.telegram}
              onChange={(e) => setF({ ...f, telegram: e.target.checked })}
            />
            Telegram
          </label>
        </div>
        <ErrorNote error={act.error} />
        <div className="row">
          <button disabled={act.busy}>Save as draft</button>
        </div>
      </form>
      <Loaded state={state} isEmpty={(d) => !d.items.length} empty="No announcements yet.">
        {(d) => (
          <div className="stack">
            {d.items.map((a) => (
              <div key={a.id} className="card stack">
                <div className="row between">
                  <div>
                    <span className={`pill ${a.kind === 'ad' ? 'warn' : ''}`}>
                      {a.kind === 'ad' ? 'Ad' : 'Notice'}
                    </span>{' '}
                    <strong>
                      {a.label ? `${a.label} ` : ''}
                      {a.title}
                    </strong>
                  </div>
                  <span className={`pill ${a.status === 'published' ? '' : 'grey'}`}>
                    {a.status}
                  </span>
                </div>
                <p className="small">{a.body}</p>
                <span className="muted small">
                  {audienceText(a.audience)} · {a.channels.join(', ')} · from{' '}
                  {shortDate(a.startsAt)}
                  {a.endsAt ? ` to ${shortDate(a.endsAt)}` : ''}
                  {a.sentAt ? ` · messages sent ${shortDate(a.sentAt)}` : ''}
                </span>
                {a.status !== 'draft' ? <StatsLine id={a.id} /> : null}
                <div className="row">
                  {a.status === 'draft' ? (
                    <button onClick={() => setStatus(a, 'published')}>Publish</button>
                  ) : null}
                  {a.status === 'published' ? (
                    <button className="ghost" onClick={() => setStatus(a, 'withdrawn')}>
                      Withdraw
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}
