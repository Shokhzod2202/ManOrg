'use client';
import { useRouter } from 'next/navigation';
import { Icon } from '../../../components/icons';
import { Loaded, PageHead } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { useLoad } from '../../../lib/use-load';
import { intl, t } from '../../../lib/i18n';
import { localDate } from '../../../lib/dates';
import { openOtherApp } from '../../../lib/handoff';
import { type Notice, pageOf, textOf } from '../../../lib/notices';

function when(iso: string): string {
  return localDate(new Date(iso), intl(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Seoul',
  });
}

export default function Notifications() {
  const { orgs, org, chooseOrg } = useSession();
  const router = useRouter();
  const state = useLoad(() => get<{ items: Notice[] }>('/notifications', { org: null }));
  const orgOf = (id: string | null) => orgs.find((m) => m.organization.id === id) ?? null;
  const unread = (state.data?.items ?? []).filter((n) => !n.readAt).length;

  async function readAll() {
    await post('/notifications/read-all', undefined, { org: null }).catch(() => undefined);
    void state.reload();
  }

  async function open(n: Notice) {
    if (!n.readAt)
      await post(`/notifications/${n.id}/read`, undefined, { org: null }).catch(() => undefined);
    const m = orgOf(n.organizationId);
    const bakeryOrg = m?.organization.type === 'provider';
    const href = pageOf(n, bakeryOrg, m?.organization.type === 'distributor', Boolean(m));
    if (bakeryOrg) {
      void openOtherApp(href);
      return;
    }
    if (m && m.organization.id !== org?.organization.id) chooseOrg(m.organization.id);
    router.push(href);
  }

  return (
    <div className="stack">
      <PageHead
        title={t('Notifications')}
        sub={unread ? t('{unread} unread', { unread }) : undefined}
        actions={
          unread ? (
            <button className="ghost" onClick={() => void readAll()}>
              <Icon name="check" size={18} /> {t('Mark all read')}
            </button>
          ) : null
        }
      />
      <Loaded
        state={state}
        empty={t('No notifications yet.')}
        isEmpty={(d) => d.items.length === 0}
      >
        {(d) => (
          <div className="list">
            {d.items.map((n) => {
              const name = orgOf(n.organizationId)?.organization.name;
              const extra = [n.details?.contractor, n.details?.item, n.details?.by]
                .filter(Boolean)
                .join(' · ');
              return (
                <button
                  key={n.id}
                  type="button"
                  className={`list-row notice-row${n.readAt ? '' : ' unread'}`}
                  onClick={() => void open(n)}
                >
                  <span className="ico">
                    <Icon name="bell" />
                  </span>
                  <span className="grow">
                    <b>{textOf(n, Boolean(orgOf(n.organizationId)))}</b>
                    {(n.type === 'chat.message' || n.type === 'checkout.chat_message') &&
                    typeof n.payload.preview === 'string' ? (
                      <span className="small">{n.payload.preview}</span>
                    ) : null}
                    {extra ? <span className="small">{extra}</span> : null}
                    <span className="muted small">
                      {when(n.createdAt)}
                      {name ? ` · ${name}` : ''}
                    </span>
                  </span>
                  {n.readAt ? null : <span className="dot" aria-label={t('Unread')} />}
                </button>
              );
            })}
          </div>
        )}
      </Loaded>
    </div>
  );
}
