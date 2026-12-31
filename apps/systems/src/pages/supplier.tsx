import { type ReactElement, useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  Badge,
  C,
  Card,
  H2,
  Icon,
  type IconName,
  LinkBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Page,
  pct,
  Row,
  t,
  tabLabel,
  Txt,
  useLoad,
} from '@manorg/app-native';
import { useOpen } from '../lib/open';
import { useOrg, useSession } from '../lib/session';
import { nextCutoff, type Supplier } from '../lib/suppliers';
import { AiPrompt } from '../parts/ai-prompt';
import { OrderCatalog } from '../parts/order/catalog';
import { SupplierLogo } from '../parts/supplier-logo';
import { mark, ORDER_PROMPT, sortSuppliers } from '../shared';
import { SupplierMoney } from '../parts/money/supplier-money';
import { OrdersAndInvoices } from './invoices';
import type { PageProps } from './props';

type Tab = 'catalog' | 'invoices' | 'finance' | 'chat' | 'documents';
const TABS: [Tab, string, IconName][] = [
  ['catalog', mark('Catalog'), 'tag'],
  ['invoices', mark('Invoices'), 'receipt'],
  ['finance', mark('Finance'), 'wallet'],
  ['chat', mark('Chat'), 'chat'],
  ['documents', mark('Documents'), 'doc'],
];

/** One supplier: its catalog to order from, and the way to its invoices, money, chat and papers. */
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
        : 'catalog',
  );
  const list = useLoad<{ items: Supplier[] }>('/market/suppliers');
  const chats = useLoad<{ items: { partnerId: string; unread: number }[] }>('/market/chats');
  const unread = chats.data?.items.find((c) => c.partnerId === id)?.unread ?? 0;
  const s = list.data?.items.find((x) => x.organization.id === id && x.status === 'approved');
  // Money with a supplier is for admins, not for a store's Manager.
  const tabs = TABS.filter(([k]) => k !== 'finance' || org.role === 'admin');
  if (!s)
    return (
      <Page bottom={bottom}>
        <Loaded state={list}>
          {() => (
            <Card>
              <Txt>{t('This supplier is not in your list, or has not approved you yet.')}</Txt>
              <LinkBtn label={t('Back to Suppliers')} onPress={() => go('/app/distributors')} />
            </Card>
          )}
        </Loaded>
      </Page>
    );
  const head = (
    <>
      <SupplierHead s={s} />
      <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="tablist">
        {tabs.map(([k, label, icon]) => {
          const on = k === tab;
          return (
            <Pressable
              key={k}
              testID={`tab-${k}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => {
                if (k === 'catalog' || k === 'invoices' || k === 'finance') setTab(k);
                else go(`/app/distributors/${id}?tab=${k}`);
              }}
              style={{
                flex: 1,
                minHeight: 52,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? C.mainSoft : 'transparent',
              }}
            >
              <View style={{ paddingHorizontal: 12 }}>
                <Icon name={icon} size={20} color={on ? C.main : C.muted} />
                {k === 'chat' && unread ? <Badge n={unread} /> : null}
              </View>
              <Txt
                size={11}
                w={on ? 700 : 600}
                color={on ? C.main : C.muted}
                numberOfLines={1}
                maxFontSizeMultiplier={1.1}
              >
                {tabLabel(label)}
              </Txt>
            </Pressable>
          );
        })}
      </View>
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
  return <OrderCatalog supplier={s} bottom={bottom} head={head} />;
}

function SupplierHead({ s, children }: { s: Supplier; children?: ReactElement | null }) {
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
