import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import {
  api,
  Btn,
  Card,
  Empty,
  Loaded,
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
import { dayText } from '../lib/days';
import { linesOf } from '../lib/order-draft';
import { useOpen } from '../lib/open';
import {
  type Draft,
  draftPath,
  DRAFTS,
  keepOrder,
  keptOrders,
  type KeptOrder,
  truckChanged,
  truckNews,
} from '../lib/truck';
import { ConfirmSheet } from '../parts/confirm-sheet';
import type { PageProps } from './props';

type Asking = { supplier: { id: string; name: string }; lines: number; draft: Draft | null };

/** Orders saved to finish later, one per supplier, and those only this phone has. */
export function Truck({ bottom }: PageProps) {
  const go = useOpen();
  const list = useLoad<{ items: Draft[] }>(DRAFTS);
  const [kept, setKept] = useState<KeptOrder[]>([]);
  const [asking, setAsking] = useState<Asking | null>(null);
  const act = useAction();
  const { reload } = list;
  const load = useCallback(() => {
    void reload();
    void keptOrders().then((all) => setKept(Object.values(all)));
  }, [reload]);
  useFocusEffect(load);
  useEffect(() => truckNews.on(load), [load]);
  const keptIds = new Set(kept.map((k) => k.supplier.id));

  const discard = async () => {
    if (!asking) return;
    const { draft, supplier } = asking;
    const ok = await act.run(async () => {
      if (draft) await api.post(`${DRAFTS}/${draft.id}/discard`, {});
      await keepOrder(supplier.id, null);
      return true;
    });
    if (!ok) return;
    setAsking(null);
    truckChanged();
  };
  const buttons = (path: string, review: string, a: Asking) => (
    <>
      <Btn label={t('Place order')} onPress={() => go(review)} testID="checkout" />
      <Row>
        <Btn
          style={{ flex: 1 }}
          kind="ghost"
          label={t('Continue')}
          onPress={() => go(path)}
          testID="continue"
        />
        <Btn
          style={{ flex: 1 }}
          kind="danger"
          label={t('Discard')}
          onPress={() => setAsking(a)}
          testID="discard"
        />
      </Row>
    </>
  );
  const names = (lines: { key: string; name: string; n: number }[]) => (
    <View style={{ gap: 4 }}>
      {lines.slice(0, 4).map((l) => (
        <Row key={l.key} between>
          <Txt size={14} style={{ flex: 1 }}>
            {l.name}
          </Txt>
          <Txt size={14} w={700}>
            × {l.n}
          </Txt>
        </Row>
      ))}
      {lines.length > 4 ? <Muted>{t('+ {n} more', { n: lines.length - 4 })}</Muted> : null}
    </View>
  );

  return (
    <Page
      bottom={bottom}
      testID="truck-page"
      refresh={<RefreshControl refreshing={false} onRefresh={load} />}
    >
      {kept.map((k) => {
        const lines = linesOf(k.qty);
        const supplier = { supplier: k.supplier };
        const total = lines.reduce((s, [p, n]) => s + (k.names[p]?.yourPrice ?? 0) * n, 0);
        return (
          <Card key={k.supplier.id} testID="kept-order">
            <Row between>
              <Txt size={17} w={700} style={{ flex: 1 }}>
                {k.supplier.name}
              </Txt>
              <Pill kind="warn" label={t('On this phone')} />
            </Row>
            <Muted>{t('Not on the truck yet. Open it to go on or to save it on the truck.')}</Muted>
            {names(lines.map(([p, n]) => ({ key: p, name: k.names[p]?.name ?? '?', n })))}
            <Txt w={700}>
              {k.supplier.manual && lines.every(([p]) => k.names[p]?.yourPrice == null)
                ? t('{n} lines', { n: lines.length })
                : t('{n} lines · {total}', { n: lines.length, total: won(total) })}
            </Txt>
            {buttons(draftPath(supplier), draftPath(supplier, true), {
              supplier: k.supplier,
              lines: lines.length,
              draft: list.data?.items.find((d) => d.supplier.id === k.supplier.id) ?? null,
            })}
          </Card>
        );
      })}
      <Loaded state={list}>
        {(d) => {
          const drafts = d.items.filter((x) => !keptIds.has(x.supplier.id));
          if (!drafts.length) return kept.length ? null : <Empty>{t('The truck is empty.')}</Empty>;
          return (
            <>
              {drafts.map((x) => (
                <Card key={x.id} testID="draft">
                  <Row between>
                    <Txt size={17} w={700} style={{ flex: 1 }}>
                      {x.supplier.name}
                    </Txt>
                    <Muted>{dayText(x.updatedAt)}</Muted>
                  </Row>
                  {names(x.lines.map((l) => ({ key: l.productId, name: l.name, n: l.quantity })))}
                  <Txt w={700}>
                    {/* A Manual supplier's items often have no price: then no ₩0. */}
                    {x.supplier.manual && x.lines.every((l) => l.unitPrice === null)
                      ? t('{n} lines', { n: x.lineCount })
                      : t('{n} lines · {total}', {
                          n: x.lineCount,
                          total: won(x.estimatedTotal),
                        })}
                  </Txt>
                  {buttons(draftPath(x), draftPath(x, true), {
                    supplier: x.supplier,
                    lines: x.lineCount,
                    draft: x,
                  })}
                </Card>
              ))}
            </>
          );
        }}
      </Loaded>
      <ConfirmSheet
        open={asking !== null}
        danger
        title={t('Discard this order?')}
        text={
          asking
            ? t('{n} lines for {name} will be thrown away.', {
                n: asking.lines,
                name: asking.supplier.name,
              })
            : ''
        }
        ok={t('Discard')}
        busy={act.busy}
        error={act.error}
        onConfirm={() => void discard()}
        onCancel={() => setAsking(null)}
      />
    </Page>
  );
}
