'use client';
import { useEffect } from 'react';
import { get, post } from '../lib/api';
import { useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

interface Announcement {
  id: string;
  kind: 'notice' | 'ad';
  title: string;
  label: string | null;
  body: string;
  linkUrl: string | null;
}

/** Notices from Haydar, and ads only for people who allowed them (store platform M5). */
export function Announcements() {
  const state = useLoad(() => get<{ items: Announcement[] }>('/announcements', { org: null }));
  const items = state.data?.items ?? [];
  const ids = items.map((a) => a.id).join(',');
  useEffect(() => {
    for (const id of ids ? ids.split(',') : [])
      void post(`/announcements/${id}/receipts`, { event: 'seen' }, { org: null }).catch(
        () => undefined,
      );
  }, [ids]);
  if (!items.length) return null;
  async function mark(id: string, event: 'clicked' | 'dismissed') {
    await post(`/announcements/${id}/receipts`, { event }, { org: null }).catch(() => undefined);
    if (event === 'dismissed') void state.reload();
  }
  return (
    <div className="stack">
      {items.map((a) => (
        <div key={a.id} className="notice row between">
          <div>
            <strong>
              {a.label ? `${a.label} ` : ''}
              {a.title}
            </strong>
            <div className="small">{a.body}</div>
            {a.linkUrl ? (
              <a
                href={a.linkUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => void mark(a.id, 'clicked')}
              >
                {t('Learn more')}
              </a>
            ) : null}
          </div>
          <button className="ghost" onClick={() => void mark(a.id, 'dismissed')}>
            {t('Dismiss')}
          </button>
        </div>
      ))}
    </div>
  );
}
