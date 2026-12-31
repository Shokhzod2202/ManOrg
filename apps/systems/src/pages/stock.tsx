import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  Share,
  View,
} from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  ErrorNote,
  H1,
  LinkBtn,
  Loaded,
  messageOf,
  Muted,
  Page,
  Row,
  SavedNote,
  t,
  Txt,
  useLoad,
} from '@manorg/app-native';
import { useHabit } from '../lib/habit';
import { runsIt } from '../lib/menu';
import { useOpen } from '../lib/open';
import { workSent } from '../lib/outbox';
import { useOrg } from '../lib/session';
import type { StockRow } from '../lib/stock';
import { paceLine, shortDay } from '../lib/stock-words';
import { AiPrompt } from '../parts/ai-prompt';
import { Chips } from '../parts/chips';
import { OfferSheet } from '../parts/offer-sheet';
import { SearchBox } from '../parts/scan-button';
import { Approvals, type PendingCount } from '../parts/stock/approvals';
import { Count } from '../parts/stock/count';
import { ItemDetail } from '../parts/stock/detail';
import { LineHead, type LineProps, StockLine } from '../parts/stock/line';
import { type NearList, NearExpiry } from '../parts/stock/near-expiry';
import { Overview } from '../parts/stock/overview';
import {
  COVERS,
  matchesSearch,
  scaleItemBarcodes,
  showsInList,
  type StatusItem,
  STOCK_PROMPT,
  type StockFilter,
  type StockStatus,
} from '../shared';
import type { PageProps } from './props';

type View_ = 'stock' | 'expiring' | 'count' | 'approve';
const VIEWS: View_[] = ['stock', 'expiring', 'count', 'approve'];
const COVER_PICKS = ['7', '14', '28'] as const;
/** The number tiles follow once, after the last of several quick taps. */
const SETTLE_MS = 500;

type Line = Omit<LineProps, 'open' | 'onToggle' | 'children' | 'first'>;
type RowOf = { kind: 'line'; line: Line } | { kind: 'divider'; n: number };

/** Stock for a store, Warehouse for a distributor: the website's lists, tiles and buttons. */
export function Stock({ path, bottom, inTab }: PageProps) {
  const org = useOrg();
  const go = useOpen();
  const runs = runsIt(org);
  const store = org.organization.type === 'contractor';
  const asked = VIEWS.find((v) => path.endsWith(`?view=${v}`));
  const [view, setView] = useState<View_>(asked ?? 'stock');
  const [filter, setFilterOnly] = useState<StockFilter>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [ordering, setOrdering] = useState<{ id: string; name: string } | null>(null);
  const [ordered, setOrdered] = useState<ReadonlySet<string>>(new Set());
  const [cover, setCover] = useHabit<'7' | '14' | '28'>('stock.cover', '14', COVER_PICKS);

  const stock = useLoad<{ items: StockRow[] }>('/market/stock');
  const status = useLoad<StockStatus>(`/market/stock/status?cover=${cover}`);
  const near = useLoad<NearList>('/market/stock/expiring');
  const pending = useLoad<{ items: PendingCount[] }>(
    runs ? '/market/stock/counts?status=pending' : null,
  );
  const [a, b, c, d] = [stock.reload, status.reload, near.reload, pending.reload];
  const reload = useCallback(() => {
    void a();
    void b();
    void c();
    void d();
  }, [a, b, c, d]);
  useEffect(() => workSent.on((w) => w.kind === 'stock' && reload()), [reload]);

  // Stop selling takes an item out of the lists; it stays in place until another list is opened,
  // so a slip can be undone where it happened.
  const [selling, setSelling] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [justChanged, setJustChanged] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const taps = useRef(0);
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(later.current), []);
  const setFilter = useCallback((f: StockFilter) => {
    setFilterOnly(f);
    setJustChanged(new Set());
    setOpen(null);
  }, []);
  const changeSelling = useCallback(
    async (id: string, on: boolean) => {
      const tap = ++taps.current;
      clearTimeout(later.current);
      setError(null);
      setSelling((was) => new Map(was).set(id, on));
      setJustChanged((was) => new Set(was).add(id));
      try {
        await api.put(`/market/products/${id}/selling`, { selling: on });
      } catch (e) {
        setError(messageOf(e));
        setSelling((was) => new Map(was).set(id, !on));
      }
      if (tap !== taps.current) return;
      later.current = setTimeout(() => {
        void Promise.all([a(), b()]).then(() => {
          if (tap === taps.current) setSelling(new Map());
        });
      }, SETTLE_MS);
    },
    [a, b],
  );

  const rows = useMemo(
    () =>
      (stock.data?.items ?? []).map((p) =>
        selling.has(p.productId) ? { ...p, sellingStopped: !selling.get(p.productId) } : p,
      ),
    [stock.data, selling],
  );
  const byId = useMemo(() => new Map(rows.map((p) => [p.productId, p])), [rows]);
  const info = useMemo(
    () => new Map((status.data?.items ?? []).map((i) => [i.productId, i])),
    [status.data],
  );
  const code = q.trim();
  const canOrder = runs && store && ['low', 'out', 'to_order'].includes(filter);
  const canStop = runs && store;
  const toOrder = filter === 'to_order' && !code && status.data;
  const salesDays = status.data?.salesDays ?? 28;

  const list = useMemo((): RowOf[] => {
    if (toOrder)
      return toOrder.items
        .filter((i) => i.suggest > 0 || justChanged.has(i.productId))
        .map((i) => ({
          kind: 'line',
          line: orderLine(i, byId.get(i.productId)?.sellingStopped === true),
        }));
    const scale = code ? scaleItemBarcodes(code) : [];
    const found = rows.filter(
      (p) =>
        showsInList(
          filter,
          {
            stopped: p.sellingStopped === true,
            needsCount: p.needsCount === true,
            justChanged: justChanged.has(p.productId),
            searching: code !== '',
          },
          info.get(p.productId),
        ) &&
        (!code ||
          (p.barcodes ?? []).some((x) => x === code || scale.includes(x)) ||
          matchesSearch(code, [p.name, p.productCode])),
    );
    // What is on the shelf first; the rest under a line.
    const line = (p: StockRow): RowOf => ({
      kind: 'line',
      line: stockLine(p, info.get(p.productId), filter, salesDays),
    });
    const has = found.filter((p) => p.onHand > 0);
    const none = found.filter((p) => p.onHand <= 0);
    return [
      ...has.map(line),
      ...(has.length && none.length ? [{ kind: 'divider' as const, n: none.length }] : []),
      ...none.map(line),
    ];
  }, [toOrder, rows, byId, info, filter, code, justChanged, salesDays]);

  const toggle = useCallback((id: string) => setOpen((o) => (o === id ? null : id)), []);
  const onOrder = useCallback((id: string, name: string) => setOrdering({ id, name }), []);
  const onSelling = useCallback(
    (id: string, on: boolean) => void changeSelling(id, on),
    [changeSelling],
  );

  const nearItems = new Set(near.data?.items.map((i) => i.product.id)).size;
  const waiting = pending.data?.items.length ?? 0;
  const views: [View_, string][] = [
    ['stock', t('Stock')],
    ['expiring', `${t('Near expiry')}${nearItems ? ` (${nearItems})` : ''}`],
    ['count', t('Count')],
    ...(runs
      ? [['approve', `${t('To approve')}${waiting ? ` (${waiting})` : ''}`] as [View_, string]]
      : []),
  ];
  const stopped = rows.filter((p) => p.sellingStopped).length;
  const needs = rows.filter((p) => p.needsCount && !p.sellingStopped).length;

  const head = (
    <View style={{ gap: 12 }}>
      {inTab || view === 'stock' ? (
        <Row between>
          {inTab ? <H1>{store ? t('Stock') : t('Warehouse')}</H1> : <View />}
          {view === 'stock' ? (
            <Btn small label={t('Stock in or out')} icon="scan" onPress={() => go('/app/scan')} />
          ) : null}
        </Row>
      ) : null}
      <Tabs items={views} on={view} onPick={setView} />
      <SavedNote at={stock.savedAt} />
    </View>
  );
  const pull = <RefreshControl refreshing={false} onRefresh={reload} />;

  if (view === 'count' && stock.data)
    return (
      <Count stock={stock.data.items} runs={runs} head={head} bottom={bottom} onDone={reload} />
    );
  if (view !== 'stock')
    return (
      <Page bottom={bottom} testID="stock" refresh={pull}>
        {head}
        {view === 'expiring' ? (
          <>
            <NearExpiry state={near} onHand={(id) => byId.get(id)?.onHand} onDone={reload} />
            {runs ? <AlertSettings /> : null}
          </>
        ) : view === 'approve' ? (
          <Approvals state={pending} onDone={reload} />
        ) : (
          <Loaded state={stock}>{() => null}</Loaded>
        )}
      </Page>
    );

  const listHead: ReactElement = (
    <View style={{ gap: 12, paddingBottom: 12 }}>
      {head}
      <SearchBox
        value={q}
        onChange={setQ}
        placeholder={t('Search by name, code or barcode')}
        label={t('Search stock')}
        testID="stock-search"
      />
      {code ? null : status.data ? (
        <Overview
          s={status.data}
          filter={filter}
          onFilter={setFilter}
          onCount={() => setView('count')}
          onStockIn={() => go('/app/scan')}
        />
      ) : (
        <Loaded state={status}>{() => null}</Loaded>
      )}
      <Chips
        slide
        items={[
          {
            id: 'needs_count',
            label: `${t('Needs count')} ${needs}`,
            testID: 'filter-needs-count',
          },
          ...(stopped || filter === 'stopped'
            ? [
                {
                  id: 'stopped',
                  label: `${t('Stopped selling')} ${stopped}`,
                  testID: 'filter-stopped',
                },
              ]
            : []),
        ]}
        on={[filter]}
        onPress={(id) => setFilter(filter === id ? 'all' : (id as StockFilter))}
      />
      <ErrorNote error={error} />
      {filter === 'stopped' ? (
        <Muted>
          {t('These are out of your stock lists. Stock one in or count it, and it is sold again.')}
        </Muted>
      ) : null}
      {toOrder ? (
        <Card>
          <Txt w={700}>{t('Order enough for')}</Txt>
          <Chips
            items={COVERS.map(([n, l]) => ({ id: String(n), label: t(l) }))}
            on={[cover]}
            onPress={(v) => setCover(v as '7' | '14' | '28')}
          />
        </Card>
      ) : filter !== 'all' ? (
        <Row between>
          <Muted>{t('{n} shown', { n: list.filter((r) => r.kind === 'line').length })}</Muted>
          <LinkBtn label={t('Show all')} onPress={() => setFilter('all')} />
        </Row>
      ) : null}
      {list.length ? (
        <View style={{ marginBottom: -12 }}>
          <LineHead
            number={toOrder ? t('To order') : t('On hand')}
            tools={(canOrder ? 1 : 0) + (canStop ? 1 : 0)}
          />
        </View>
      ) : null}
    </View>
  );

  return (
    <>
      <FlatList
        testID="stock"
        style={{ flex: 1, backgroundColor: C.paper }}
        contentContainerStyle={{ padding: 14, paddingBottom: bottom }}
        data={list}
        extraData={open}
        keyExtractor={(r) => (r.kind === 'line' ? r.line.id : 'divider')}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        initialNumToRender={14}
        refreshControl={pull}
        ListHeaderComponent={listHead}
        renderItem={({ item: r, index }) => {
          if (r.kind === 'divider')
            return (
              <View
                style={{ backgroundColor: C.greySoft, paddingHorizontal: 14, paddingVertical: 8 }}
              >
                <Muted>{t('Not in stock ({n})', { n: r.n })}</Muted>
              </View>
            );
          const opened = open === r.line.id;
          const p = opened ? byId.get(r.line.id) : undefined;
          return (
            <StockLine
              {...r.line}
              first={index === 0}
              open={opened}
              onToggle={toggle}
              onOrder={canOrder ? onOrder : undefined}
              ordered={ordered.has(r.line.id)}
              onSelling={canStop ? onSelling : undefined}
            >
              {p ? <ItemDetail item={p} runs={runs} onDone={reload} /> : null}
            </StockLine>
          );
        }}
        ListEmptyComponent={
          stock.data ? (
            <Muted center style={{ padding: 24 }} testID="stock-none">
              {!stock.data.items.length
                ? t('No products yet. Add products first, then stock them in.')
                : code
                  ? t('Nothing matches “{q}”. Try fewer letters, or scan the barcode.', { q: code })
                  : toOrder
                    ? toOrder.summary.neverStocked
                      ? t('Nothing to suggest until sales are recorded.')
                      : t(
                          'Nothing is running out. Items show here when fewer than {n} days are left.',
                          { n: toOrder.lowDays },
                        )
                    : t('No items here.')}
            </Muted>
          ) : (
            <Loaded state={stock}>{() => null}</Loaded>
          )
        }
        ListFooterComponent={
          <View style={{ gap: 12, paddingTop: 12 }}>
            {toOrder && list.length ? (
              <>
                <Btn
                  kind="ghost"
                  icon="send"
                  label={t('Share the list')}
                  onPress={() =>
                    void share(
                      toOrder.items.filter(
                        (i) => i.suggest > 0 && !byId.get(i.productId)?.sellingStopped,
                      ),
                    )
                  }
                />
                <Muted>
                  {t(
                    'From how fast each item sold over the last {n} days, minus what is on the shelf. Check it before you order.',
                    { n: toOrder.salesDays },
                  )}
                </Muted>
              </>
            ) : null}
            <AiPrompt
              title={t('Let your AI assistant count in your stock or plan what to order')}
              intro={t(
                'Copy this prompt, then give your assistant your shelf count, or just ask what to order.',
              )}
              prompt={STOCK_PROMPT}
            />
          </View>
        }
      />
      <OfferSheet
        item={ordering}
        suggest={ordering ? info.get(ordering.id)?.suggest : undefined}
        onAdded={() => ordering && setOrdered((was) => new Set(was).add(ordering.id))}
        onClose={() => setOrdering(null)}
      />
    </>
  );
}

/** Office settings that are set once stay on the website. */
function AlertSettings() {
  const go = useOpen();
  return (
    <LinkBtn
      label={t('Expiry alerts and how many days count as near')}
      onPress={() => go('/app/inventory?view=expiring&all=1')}
    />
  );
}

function Tabs({
  items,
  on,
  onPick,
}: {
  items: [View_, string][];
  on: View_;
  onPick: (v: View_) => void;
}) {
  const row = useRef<ScrollViewInstance>(null);
  // The last two start off the edge of a small phone; the open one must be readable.
  const atEnd = on === 'count' || on === 'approve';
  return (
    <ScrollView
      ref={row}
      onContentSizeChange={() => atEnd && row.current?.scrollToEnd({ animated: false })}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      style={{ marginHorizontal: -14, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: 14, gap: 6 }}
    >
      {items.map(([id, label]) => (
        <Pressable
          key={id}
          testID={`view-${id}`}
          accessibilityRole="tab"
          accessibilityState={{ selected: on === id }}
          onPress={() => onPick(id)}
          style={{
            minHeight: 44,
            paddingHorizontal: 14,
            borderRadius: 22,
            justifyContent: 'center',
            backgroundColor: on === id ? C.main : C.mainSoft,
          }}
        >
          <Txt w={700} size={14} color={on === id ? C.onMain : C.main}>
            {label}
          </Txt>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function stockLine(
  p: StockRow,
  s: StatusItem | undefined,
  filter: StockFilter,
  salesDays: number,
): Line {
  const ordering = filter === 'low' || filter === 'out' || filter === 'to_order';
  const pace = paceLine(s, salesDays);
  // What every line of the open list has in common is not repeated on each.
  const flags = [
    p.expired && { text: t('Expired'), bad: true },
    s?.state === 'out' && filter !== 'out' && { text: t('Out'), bad: true },
    s?.state === 'low' && filter !== 'low' && { text: t('Running out'), bad: false },
    p.needsCount && filter !== 'needs_count' && { text: t('Needs count'), bad: false },
  ].filter((f) => f !== false && f !== undefined);
  const expiry = p.nearestExpiry
    ? t('next expiry {nearestExpiry}', { nearestExpiry: shortDay(p.nearestExpiry) })
    : t('no expiry');
  return {
    id: p.productId,
    name: p.name,
    flags: flags as { text: string; bad: boolean }[],
    meta: [
      p.productCode && !ordering ? p.productCode : null,
      ordering && pace ? null : p.nearestExpiry || !pace ? expiry : null,
      pace,
    ]
      .filter(Boolean)
      .join(' · '),
    number: String(p.onHand),
    red: p.onHand < 0,
    stopped: p.sellingStopped,
    testID: `stock-${p.name}`,
  };
}

const boxText = (n: number) => (n === 1 ? t('1 box') : t('{n} boxes', { n }));

function orderLine(i: StatusItem, stopped: boolean): Line {
  return {
    id: i.productId,
    name: i.name,
    meta: [
      i.onHand > 0 ? t('{n} left', { n: i.onHand }) : t('none left'),
      i.perDay > 0 ? t('sells {n} a day', { n: String(i.perDay) }) : null,
    ]
      .filter(Boolean)
      .join(' · '),
    number: String(i.suggestBoxes ? i.suggestBoxes * i.caseQuantity! : i.suggest),
    under: i.suggestBoxes ? boxText(i.suggestBoxes) : undefined,
    stopped,
    testID: `order-${i.name}`,
  };
}

/** The list as text for a supplier, through the phone's own share sheet. */
async function share(items: StatusItem[]) {
  const amount = (i: StatusItem) =>
    i.suggestBoxes
      ? t('{boxes} boxes ({n})', { boxes: i.suggestBoxes, n: i.suggestBoxes * i.caseQuantity! })
      : String(i.suggest);
  await Share.share({ message: items.map((i) => `${i.name}: ${amount(i)}`).join('\n') }).catch(
    () => undefined,
  );
}
