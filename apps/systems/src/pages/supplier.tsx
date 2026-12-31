import { type ReactElement, useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  ErrorNote,
  H2,
  Icon,
  IconBtn,
  LinkBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Notice,
  Page,
  pct,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { useOpen } from '../lib/open';
import { useOrg, useSession } from '../lib/session';
import { recentDay } from '../lib/days';
import { runsIt } from '../lib/menu';
import { nextCutoff, pastAsSupplier, type PastSupplier, type Supplier } from '../lib/suppliers';
import { AiPrompt } from '../parts/ai-prompt';
import { OrderCatalog } from '../parts/order/catalog';
import { type PageTab, PageTabs } from '../parts/page-tabs';
import { SupplierLogo } from '../parts/supplier-logo';
import { mark, ORDER_PROMPT, sortSuppliers } from '../shared';
import { SupplierMoney } from '../parts/money/supplier-money';
import { PartnerChat } from '../parts/partner/chat';
import { SharedDocs } from '../parts/partner/docs';
import { LeaveSupplier } from '../parts/partner/leave';
import { OrdersAndInvoices } from './invoices';
import type { PageProps } from './props';

type Tab = 'catalog' | 'invoices' | 'finance' | 'chat' | 'documents';
const TABS: PageTab<Tab>[] = [
  ['catalog', mark('Order'), 'tag'],
  ['invoices', mark('Invoices'), 'receipt'],
  ['finance', mark('Finance'), 'wallet'],
  ['chat', mark('Chat'), 'chat'],
  ['documents', mark('Documents'), 'doc'],
];

/**
 * One supplier: ordering first, then its invoices, money, chat and papers. What is changed rarely
 * is behind the gear.
 */
export function SupplierPage({ path, bottom }: PageProps) {
  const id = path.split('?')[0]!.split('/').at(-1)!;
  const org = useOrg();
  const go = useOpen();
  const asked = new URLSearchParams(path.split('?')[1] ?? '').get('tab') ?? '';
  const [tab, setTab] = useState<Tab>(
    asked === 'invoices' || asked === 'orders'
      ? 'invoices'
      : asked === 'finance' || asked === 'money'
        ? 'finance'
        : asked === 'chat' || asked === 'documents'
          ? asked
          : 'catalog',
  );
  const list = useLoad<{ items: Supplier[] }>('/market/suppliers');
  const chats = useLoad<{ items: { partnerId: string; unread: number }[] }>('/market/chats');
  const unread = chats.data?.items.find((c) => c.partnerId === id)?.unread ?? 0;
  const s = list.data?.items.find((x) => x.organization.id === id && x.status === 'approved');
  const runs = runsIt(org);
  // A disconnected supplier opens for its old records.
  const past = useLoad<{ items: PastSupplier[] }>(
    list.data && !s && runs ? '/market/suppliers/disconnected' : null,
  );
  // Money with a supplier is for admins, not for a store's Manager.
  const tabs = TABS.filter(([k]) => k !== 'finance' || org.role === 'admin');
  const old = past.data?.items.find((p) => p.organization.id === id);
  if (list.data && !s && old) return <PastSupplierPage p={old} bottom={bottom} />;
  if (!s)
    return (
      <Page bottom={bottom}>
        <Loaded<unknown> state={list.data && runs ? past : list}>{() => <NotYours />}</Loaded>
      </Page>
    );
  const head = (
    <>
      <SupplierHead
        s={s}
        onSettings={runs ? () => go(`/app/distributors/${id}/settings`) : undefined}
      />
      <PageTabs tabs={tabs} tab={tab} badges={{ chat: unread }} onTab={setTab} />
    </>
  );
  if (tab === 'invoices')
    return (
      <Page bottom={bottom} testID="supplier-invoices">
        {head}
        <OrdersAndInvoices suppliers={[s]} />
      </Page>
    );
  if (tab === 'finance')
    return (
      <Page bottom={bottom} testID="supplier-money">
        {head}
        <SupplierMoney s={s} />
      </Page>
    );
  if (tab === 'documents')
    return (
      <Page bottom={bottom} testID="supplier-documents">
        {head}
        <SharedDocs partnerId={id} />
      </Page>
    );
  if (tab === 'chat')
    return (
      <PartnerChat
        partnerId={id}
        name={s.organization.name}
        head={<View style={{ paddingHorizontal: 14, paddingTop: 12, gap: 8 }}>{head}</View>}
        onRead={() => void chats.reload()}
      />
    );
  return <OrderCatalog supplier={s} bottom={bottom} head={head} />;
}

/** A disconnected supplier: its old invoices and money only, and a way to connect again. */
function PastSupplierPage({ p, bottom }: { p: PastSupplier; bottom: number }) {
  const admin = useOrg().role === 'admin';
  const [tab, setTab] = useState<Tab>('invoices');
  const [asked, setAsked] = useState(false);
  const act = useAction();
  const s = pastAsSupplier(p);
  return (
    <Page bottom={bottom} testID="past-supplier">
      <SupplierHead s={s} />
      <Notice testID="supplier-disconnected">
        <Txt>
          {t('Disconnected on {date}. Old invoices and payments only.', {
            date: recentDay(p.disconnectedAt),
          })}
        </Txt>
        {asked ? (
          <Pill label={t('Waiting for approval')} />
        ) : (
          <Btn
            kind="ghost"
            label={t('Connect again')}
            busy={act.busy}
            onPress={() =>
              void act.run(async () => {
                await api.post(`/organizations/${p.organization.id}/applications`);
                setAsked(true);
              })
            }
            testID="connect-again"
          />
        )}
        <ErrorNote error={act.error} />
      </Notice>
      <PageTabs
        tabs={TABS.filter(([k]) => k === 'invoices' || (k === 'finance' && admin))}
        tab={tab}
        onTab={setTab}
      />
      {tab === 'finance' ? <SupplierMoney s={s} /> : <OrdersAndInvoices suppliers={[s]} />}
    </Page>
  );
}

/** Standing orders, keeping this supplier oneself, and disconnecting it. */
export function SupplierSettings({ path, bottom }: PageProps) {
  const id = path.split('/').at(-2)!;
  const runs = runsIt(useOrg());
  const go = useOpen();
  const list = useLoad<{ items: Supplier[] }>('/market/suppliers');
  return (
    <Page bottom={bottom} testID="supplier-settings">
      <Loaded state={list}>
        {(d) => {
          const s = d.items.find((x) => x.organization.id === id && x.status === 'approved');
          if (!s || !runs) return <NotYours />;
          return (
            <>
              <SupplierHead s={s} />
              {s.organization.type === 'distributor' ? (
                <List>
                  <ListRow first onPress={() => go('/app/order/standing')} testID="so-open">
                    <Icon name="cal" size={20} color={C.main} />
                    <Txt w={700} style={{ flex: 1 }}>
                      {t('Standing orders')}
                    </Txt>
                    <Icon name="right" size={18} color={C.muted} />
                  </ListRow>
                </List>
              ) : null}
              <LeaveSupplier s={s} />
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}

function NotYours() {
  const go = useOpen();
  return (
    <Card>
      <Txt>{t('This supplier is not in your list, or has not approved you yet.')}</Txt>
      <LinkBtn label={t('Back to Suppliers')} onPress={() => go('/app/distributors')} />
    </Card>
  );
}

function SupplierHead({
  s,
  onSettings,
  children,
}: {
  s: Supplier;
  onSettings?: () => void;
  children?: ReactElement | null;
}) {
  return (
    <Row gap={12}>
      <SupplierLogo type={s.organization.type} url={s.organization.logoUrl} size={50} />
      <View style={{ flex: 1 }}>
        <H2>{s.organization.name}</H2>
        <Muted>
          {[
            t(s.organization.typeLabel),
            s.tier
              ? t('{name} −{discountPercent}%', {
                  name: s.tier.name,
                  discountPercent: pct(s.tier.discountPercent),
                })
              : null,
            s.organization.type === 'distributor' ? nextCutoff(s) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Muted>
        {children}
      </View>
      {onSettings ? (
        <IconBtn
          name="gear"
          label={t('Supplier settings')}
          onPress={onSettings}
          testID="supplier-gear"
        />
      ) : null}
    </Row>
  );
}

/** New order: pick the supplier, then order from its catalog. With one supplier it opens at once. */
export function NewOrder({ path, bottom }: PageProps) {
  const go = useOpen();
  const org = useOrg();
  const { me } = useSession();
  const asked = new URLSearchParams(path.split('?')[1] ?? '');
  const list = useLoad<{ items: Supplier[] }>('/market/suppliers');
  const approved = sortSuppliers(
    (list.data?.items ?? []).filter((s) => s.status === 'approved'),
    me?.preferences?.supplierOrder?.[org.organization.id],
  );
  const chosen =
    approved.find((s) => s.organization.id === asked.get('supplier')) ??
    (approved.length === 1 ? approved[0] : undefined);
  if (chosen)
    return (
      <OrderCatalog
        key={chosen.organization.id}
        supplier={chosen}
        bottom={bottom}
        review={asked.get('review') === '1'}
        head={
          <SupplierHead s={chosen}>
            {chosen.organization.type === 'distributor' ? (
              <LinkBtn label={t('Standing orders')} onPress={() => go('/app/order/standing')} />
            ) : null}
          </SupplierHead>
        }
      />
    );
  return (
    <Page bottom={bottom} testID="new-order">
      <AiPrompt
        title={t('Let your AI assistant place an order from your list')}
        intro={t('Copy this prompt, then give your assistant your order list or a photo of it.')}
        prompt={ORDER_PROMPT}
      />
      {approved.some((s) => s.organization.type === 'distributor') ? (
        <List>
          <ListRow first onPress={() => go('/app/order/standing')} testID="so-open">
            <View style={{ flex: 1 }}>
              <Txt w={700}>{t('Standing orders')}</Txt>
              <Muted>
                {t('The same order every week. We get it ready for you to check and place.')}
              </Muted>
            </View>
            <Icon name="right" size={18} color={C.muted} />
          </ListRow>
        </List>
      ) : null}
      <Loaded
        state={list}
        isEmpty={() => !approved.length}
        empty={t('No suppliers yet. Find one under Find suppliers.')}
      >
        {() => (
          <List>
            {approved.map((s, i) => (
              <ListRow
                key={s.organization.id}
                first={i === 0}
                testID="pick-supplier"
                onPress={() => go(`/app/order?supplier=${s.organization.id}`)}
              >
                <SupplierLogo type={s.organization.type} url={s.organization.logoUrl} />
                <View style={{ flex: 1 }}>
                  <Txt w={700}>{s.organization.name}</Txt>
                  <Muted>
                    {(s.organization.type === 'distributor' && nextCutoff(s)) ||
                      t(s.organization.typeLabel)}
                  </Muted>
                </View>
                <Icon name="right" size={18} color={C.muted} />
              </ListRow>
            ))}
          </List>
        )}
      </Loaded>
    </Page>
  );
}
