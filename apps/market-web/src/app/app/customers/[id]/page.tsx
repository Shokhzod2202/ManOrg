'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Chat } from '../../../../components/chat';
import { Icon } from '../../../../components/icons';
import { SharedDocs } from '../../../../components/shared-docs';
import { Loaded } from '../../../../components/ui';
import { get } from '../../../../lib/api';
import { useLoad } from '../../../../lib/use-load';
import { tabLabel, mark, t } from '../../../../lib/i18n';

type Tab = 'chat' | 'documents';
const TABS: [Tab, string, 'chat' | 'doc'][] = [
  ['chat', mark('Chat'), 'chat'],
  ['documents', mark('Documents'), 'doc'],
];

interface Customer {
  status: string;
  organization: { id: string; name: string; typeLabel: string };
}

/**
 * Decided 2026-12-08 (owner): a distributor's page for one store: the chat with it, and the
 * documents both share, where the distributor accepts the store's change of business details.
 */
export default function CustomerPage() {
  const { id } = useParams<{ id: string }>();
  const list = useLoad(() => get<{ items: Customer[] }>('/market/customers'));
  const [tab, setTab] = useState<Tab>('chat');
  const c = list.data?.items.find((x) => x.organization.id === id && x.status === 'approved');

  useEffect(() => {
    const want = new URLSearchParams(window.location.search).get('tab');
    if (want === 'chat' || want === 'documents') setTab(want);
  }, []);

  return (
    <div className="stack">
      <Link href="/app/customers" className="muted small row" style={{ gap: 4 }}>
        <Icon name="back" size={16} /> {t('Stores')}
      </Link>
      <Loaded state={list}>
        {() =>
          !c ? (
            <div className="empty">{t('This store is not in your list.')}</div>
          ) : (
            <>
              <div className="sup-head">
                <h1>{c.organization.name}</h1>
                <span className="muted small">{t(c.organization.typeLabel)}</span>
              </div>
              <nav className="tabs" role="tablist" aria-label={c.organization.name}>
                {TABS.map(([k, label, icon]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={tab === k}
                    className={tab === k ? 'on' : ''}
                    onClick={() => {
                      setTab(k);
                      const url = new URL(window.location.href);
                      url.searchParams.set('tab', k);
                      window.history.replaceState(null, '', url);
                    }}
                  >
                    <Icon name={icon} size={18} />
                    <span>{tabLabel(label)}</span>
                  </button>
                ))}
              </nav>
              {tab === 'chat' ? (
                <Chat partnerId={c.organization.id} partnerName={c.organization.name} />
              ) : (
                <SharedDocs partnerId={c.organization.id} />
              )}
            </>
          )
        }
      </Loaded>
    </div>
  );
}
