import { useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  H2,
  IconBtn,
  LinkBtn,
  Loaded,
  Muted,
  Notice,
  Page,
  Row,
  t,
  Txt,
  useLoad,
} from '@manorg/app-native';
import { useAgain } from '../lib/again';
import { useOpen } from '../lib/open';
import { useOrg } from '../lib/session';
import { OwnCatalog } from '../parts/order/own-catalog';
import { type PageTab, PageTabs } from '../parts/page-tabs';
import { PartnerChat } from '../parts/partner/chat';
import { SupplierLogo } from '../parts/supplier-logo';
import { mark, ownSupplier, type OwnSupplierAsSent } from '../shared';
import type { PageProps } from './props';

type Tab = 'order' | 'invoices' | 'finance' | 'chat' | 'documents';
const TABS: PageTab<Tab>[] = [
  ['order', mark('Order'), 'tag'],
  ['invoices', mark('Invoices'), 'receipt'],
  ['finance', mark('Finance'), 'wallet'],
  ['chat', mark('Chat'), 'chat'],
  ['documents', mark('Documents'), 'doc'],
];

/**
 * One of the store's own Manual suppliers: ordering first, as at a connected one. Chat is there
 * while the real supplier looks after the page. The other tabs and the gear open the website.
 */
export function OwnSupplierPage({ path, bottom }: PageProps) {
  const id = path.split('?')[0]!.split('/').at(-2)!;
  const asked = new URLSearchParams(path.split('?')[1] ?? '');
  const admin = useOrg().role === 'admin';
  const go = useOpen();
  const [picked, setTab] = useState<Tab>(asked.get('tab') === 'chat' ? 'chat' : 'order');
  const state = useLoad<OwnSupplierAsSent>(`/market/custom-suppliers/${id}`);
  // Items and names may have changed on the website page opened from here.
  useAgain(state.reload);
  const s = useMemo(() => (state.data ? ownSupplier(state.data) : null), [state.data]);
  const access = useLoad<{
    access: { status: string; organization: { id: string; name: string } } | null;
  }>(`/market/custom-suppliers/${id}/access`).data?.access;
  const keeper = access?.status === 'active' ? access.organization : null;
  const chats = useLoad<{ items: { partnerId: string; unread: number }[] }>(
    keeper ? '/market/chats' : null,
  );
  const unread = chats.data?.items.find((c) => c.partnerId === keeper?.id)?.unread ?? 0;
  if (!s)
    return (
      <Page bottom={bottom}>
        <Loaded state={state}>{() => null}</Loaded>
      </Page>
    );
  const tabs = TABS.filter(([k]) =>
    k === 'finance' ? admin : k === 'chat' ? keeper !== null : true,
  );
  const tab = picked === 'chat' && keeper ? 'chat' : 'order';
  const settings = () => go(`/app/suppliers/own/${id}`);
  const head = (
    <>
      <Row gap={12}>
        <SupplierLogo type="store" url={s.logoUrl} size={50} />
        <View style={{ flex: 1 }}>
          <H2>{s.name}</H2>
          <Muted>
            {[
              t('Manual'),
              t('{n} items', { n: s.items.filter((i) => !i.archived).length }),
              keeper ? t('Looked after by {name}', { name: keeper.name }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Muted>
        </View>
        <IconBtn
          name="gear"
          label={t('Supplier settings')}
          onPress={settings}
          testID="supplier-gear"
        />
      </Row>
      <PageTabs
        tabs={tabs}
        tab={tab}
        badges={{ chat: unread }}
        onTab={(k) =>
          k === 'order' || k === 'chat' ? setTab(k) : go(`/app/suppliers/own/${id}/order?tab=${k}`)
        }
      />
    </>
  );
  if (tab === 'chat')
    return (
      <PartnerChat
        partnerId={keeper!.id}
        name={keeper!.name}
        head={<View style={{ paddingHorizontal: 14, paddingTop: 12, gap: 8 }}>{head}</View>}
        onRead={() => void chats.reload()}
      />
    );
  // Archived, or moved to its own account: nothing new is ordered here.
  if (s.archived)
    return (
      <Page bottom={bottom} testID="own-supplier">
        {head}
        <Notice testID="supplier-closed">
          <Txt>
            {s.mergedInto
              ? t('Now on Haydar Store as {name}.', { name: s.mergedInto.name ?? s.name })
              : t('This supplier is archived.')}
          </Txt>
          <LinkBtn label={t('Supplier settings')} onPress={settings} />
        </Notice>
      </Page>
    );
  return (
    <OwnCatalog
      s={s}
      savedAt={state.savedAt}
      reload={state.reload}
      head={head}
      bottom={bottom}
      review={asked.get('review') === '1'}
    />
  );
}
