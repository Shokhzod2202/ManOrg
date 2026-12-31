import { useMemo, useState } from 'react';
import { RefreshControl, Switch, View } from 'react-native';
import {
  api,
  ApiError,
  Btn,
  C,
  ErrorNote,
  H1,
  Icon,
  IconBtn,
  List,
  ListRow,
  Loaded,
  messageOf,
  Muted,
  Page,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  won,
} from '@manorg/app-native';
import { runsIt } from '../lib/menu';
import { useOpen } from '../lib/open';
import { useOrg, useSession } from '../lib/session';
import { nextCutoff, type Supplier } from '../lib/suppliers';
import { SupplierLogo } from '../parts/supplier-logo';
import { move, sortSuppliers } from '../shared';
import type { PageProps } from './props';

interface Manual {
  id: string;
  name: string;
  logoUrl: string | null;
  phone: string | null;
  archived: boolean;
  mergedInto: { id: string } | null;
  autoStockIn: boolean;
  itemCount: number;
  version: number;
}

/** Everyone the store buys from, in this person's own order; a tap opens the supplier. */
export function Suppliers({ bottom }: PageProps) {
  const org = useOrg();
  const { me, reloadMe } = useSession();
  const go = useOpen();
  const runs = runsIt(org);
  const seesMoney = org.role === 'admin';
  const list = useLoad<{ items: Supplier[] }>('/market/suppliers');
  const manual = useLoad<{ items: Manual[] }>(runs ? '/market/custom-suppliers' : null);
  const [sorting, setSorting] = useState(false);
  const [local, setLocal] = useState<string[] | null>(null);
  const act = useAction();
  const saved = local ?? me?.preferences?.supplierOrder?.[org.organization.id] ?? [];
  const items = sortSuppliers(list.data?.items ?? [], saved);
  const approved = items.filter((s) => s.status === 'approved');
  const own = useMemo(
    () => (manual.data?.items ?? []).filter((m) => !m.archived && !m.mergedInto),
    [manual.data],
  );
  const reload = () => {
    void list.reload();
    void manual.reload();
  };

  const shift = async (id: string, by: -1 | 1) => {
    const supplierIds = move(
      approved.map((s) => s.organization.id),
      id,
      by,
    );
    setLocal(supplierIds);
    const ok = await act.run(async () => {
      await api.put(
        '/me/supplier-order',
        { organizationId: org.organization.id, supplierIds },
        { org: null },
      );
      return true;
    });
    if (ok) void reloadMe();
    else setLocal(null);
  };

  // Auto Stock In is switched here, beside each supplier.
  const [auto, setAuto] = useState<Record<string, boolean>>({});
  const [autoError, setAutoError] = useState<string | null>(null);
  const setAutoIn = async (id: string, on: boolean, m?: Manual) => {
    setAuto((a) => ({ ...a, [id]: on }));
    setAutoError(null);
    try {
      if (m)
        await api.patch(
          `/market/custom-suppliers/${id}`,
          { autoStockIn: on },
          { ifMatch: m.version },
        );
      else await api.put(`/market/stock/suppliers/${id}/auto-stock-in`, { on });
      if (m) void manual.reload();
    } catch (e) {
      setAuto((a) => ({ ...a, [id]: !on }));
      setAutoError(messageOf(e));
      if (e instanceof ApiError && e.status === 409) void manual.reload();
    }
  };
  const autoSwitch = (id: string, name: string, on: boolean, m?: Manual) => (
    <Row between style={{ paddingLeft: 66, paddingRight: 14, paddingBottom: 8 }}>
      <Muted>{t('Auto Stock In')}</Muted>
      <Switch
        accessibilityLabel={t('Auto Stock In for {name}', { name })}
        value={auto[id] ?? on}
        onValueChange={(v) => void setAutoIn(id, v, m)}
        trackColor={{ true: C.main, false: C.fieldLine }}
        thumbColor={C.white}
        testID="auto-stock-in"
      />
    </Row>
  );

  return (
    <Page
      bottom={bottom}
      testID="suppliers"
      refresh={<RefreshControl refreshing={false} onRefresh={reload} />}
    >
      <Row between wrap>
        <H1>{t('Suppliers')}</H1>
        <Row>
          {approved.length > 1 ? (
            <Btn
              small
              kind={sorting ? 'primary' : 'ghost'}
              label={sorting ? t('Done') : t('Sort')}
              onPress={() => setSorting(!sorting)}
              testID="sort"
            />
          ) : null}
          <Btn
            small
            kind="ghost"
            label={t('Find more')}
            onPress={() => go('/app/suppliers')}
            testID="find-more"
          />
        </Row>
      </Row>
      <ErrorNote error={act.error ?? autoError ?? manual.error} />
      <Loaded
        state={list}
        isEmpty={(d) => !d.items.length && !own.length}
        empty={t('No suppliers yet. Tap Find more to ask a distributor or bakery to supply you.')}
      >
        {() => (
          <List>
            {items.map((s, i) => {
              const { id, name, type, typeLabel, logoUrl } = s.organization;
              const waiting = s.status === 'pending';
              const at = approved.indexOf(s);
              const sorts = sorting && !waiting;
              return (
                <View
                  key={id}
                  style={i ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}
                >
                  <ListRow
                    first
                    testID="supplier"
                    onPress={waiting || sorts ? undefined : () => go(`/app/distributors/${id}`)}
                  >
                    <SupplierLogo type={type} url={logoUrl} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Txt w={700}>{name}</Txt>
                      <Muted>
                        {waiting
                          ? t('Waiting for them to approve you')
                          : type === 'distributor'
                            ? (nextCutoff(s) ?? t('No delivery day open'))
                            : t(typeLabel)}
                      </Muted>
                      {waiting || sorts ? null : (
                        <Row wrap gap={4}>
                          {seesMoney ? <Owe id={id} /> : null}
                          <Pill kind="ok" label={t('Connected')} />
                        </Row>
                      )}
                    </View>
                    {waiting ? (
                      <Pill kind="warn" label={t('Waiting')} />
                    ) : sorts ? (
                      <Row gap={6}>
                        <IconBtn
                          name="up"
                          label={t('Move {name} up', { name })}
                          back={C.mainSoft}
                          color={C.main}
                          disabled={at === 0 || act.busy}
                          onPress={() => void shift(id, -1)}
                          testID="move-up"
                        />
                        <IconBtn
                          name="down"
                          label={t('Move {name} down', { name })}
                          back={C.mainSoft}
                          color={C.main}
                          disabled={at === approved.length - 1 || act.busy}
                          onPress={() => void shift(id, 1)}
                          testID="move-down"
                        />
                      </Row>
                    ) : (
                      <Icon name="right" size={20} color={C.muted} />
                    )}
                  </ListRow>
                  {runs && !waiting && !sorting
                    ? autoSwitch(id, name, s.autoStockIn ?? false)
                    : null}
                </View>
              );
            })}
            {own.map((m, i) => (
              <View
                key={m.id}
                style={
                  i || items.length ? { borderTopWidth: 1, borderTopColor: C.line } : undefined
                }
              >
                <ListRow
                  first
                  testID="manual-supplier"
                  onPress={() => go(`/app/suppliers/own/${m.id}/order`)}
                >
                  <SupplierLogo type="store" url={m.logoUrl} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt w={700}>{m.name}</Txt>
                    <Muted>
                      {[m.phone, t('{n} items', { n: m.itemCount })].filter(Boolean).join(' · ')}
                    </Muted>
                    <Pill kind="bad" label={t('Manual')} />
                  </View>
                  <Icon name="right" size={20} color={C.muted} />
                </ListRow>
                {sorting ? null : autoSwitch(m.id, m.name, m.autoStockIn, m)}
              </View>
            ))}
          </List>
        )}
      </Loaded>
    </Page>
  );
}

/** What the store owes them, for admins only; nothing shows when it is zero. */
function Owe({ id }: { id: string }) {
  const due =
    useLoad<{ totals: { outstanding: number } }>(`/finance/summary?provider_id=${id}`).data?.totals
      .outstanding ?? 0;
  return due > 0 ? <Pill kind="warn" label={t('Owe {due}', { due: won(due) })} /> : null;
}
