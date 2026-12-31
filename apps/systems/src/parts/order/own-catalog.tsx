import { useFocusEffect } from 'expo-router';
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  ErrorNote,
  good,
  LinkBtn,
  Muted,
  Notice,
  Row,
  SavedNote,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { seoulDate } from '../../lib/days';
import { useOpen } from '../../lib/open';
import { useDraft } from '../../lib/order-draft';
import { useSession } from '../../lib/session';
import {
  categoryCounts,
  findOwn,
  inCategory,
  type OwnItem,
  type OwnOrder,
  type OwnOrderSummary,
  ownPrice,
  type OwnSupplier,
  type OwnUnit,
  ownUnitOf,
  type OwnUsual,
  switchedOwn,
  usualIn,
} from '../../shared';
import { Chips } from '../chips';
import { Viewer } from '../pictures';
import { SearchBox } from '../scan-button';
import { LeaveSheet, ReviewPill, useLeaving, UsualBar } from './bits';
import { type OwnLine, OwnReview, sumOf } from './own-review';
import { OwnRow, type OwnRowActions } from './own-row';

const named = (i: OwnItem, unit: OwnUnit) => ({
  id: i.id,
  name: i.name,
  yourPrice: ownPrice(i, unit),
});

/**
 * Ordering from one of the store's own Manual suppliers, like from a connected one: search or
 * scan, starred first, a quantity on each item in boxes or pieces, and the pill that opens the
 * review. What was picked stays on the phone as it is typed; leaving asks to save it on the truck.
 */
export function OwnCatalog({
  s,
  savedAt,
  reload,
  head,
  bottom,
  review = false,
}: {
  s: OwnSupplier;
  /** Without a signal: when this list was last read. */
  savedAt: number | null;
  reload: () => Promise<void>;
  head: ReactElement;
  bottom: number;
  /** Opens the review once the saved order is there (Place order on the truck). */
  review?: boolean;
}) {
  const { id } = s;
  const go = useOpen();
  const { me } = useSession();
  const draft = useDraft({
    id,
    name: s.name,
    manual: true,
    day: (saved) => (saved && saved >= seoulDate() ? saved : seoulDate(1)),
  });
  const { qty, ready, set, setUnit, date } = draft;
  const act = useAction();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const [viewing, setViewing] = useState<OwnItem | null>(null);
  const [repeated, setRepeated] = useState<string | null>(null);
  const [placed, setPlaced] = useState<OwnOrder | null>(null);
  const [last, setLast] = useState<OwnOrder | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const reviewed = useRef(!review);
  if (!reviewed.current && ready) {
    reviewed.current = true;
    if (draft.lines.length) setReviewing(true);
  }

  const leave = useLeaving(draft);
  // Another page on top (the truck, an invoice): saved first, and read again on the way back.
  const { dirty, save, reopen } = draft;
  const onBlur = useRef<() => void>(() => undefined);
  onBlur.current = () => {
    if (dirty && !leave.leaving) void save();
  };
  useFocusEffect(
    useCallback(() => {
      reopen();
      return () => onBlur.current();
    }, [reopen]),
  );

  const smart = me?.preferences?.smartDefaults !== false;
  const usual = useLoad<{ items: OwnUsual[] }>(
    smart && date ? `/market/custom-suppliers/${id}/usual?date=${date}` : null,
  );
  const guesses = useMemo(() => new Map(usual.data?.items.map((g) => [g.itemId, g])), [usual.data]);
  const items = useMemo(() => s.items.filter((i) => !i.archived), [s.items]);
  const guessed = (i: OwnItem) =>
    ready && qty[i.id] === undefined ? guesses.get(i.id) : undefined;
  const unitOf = (i: OwnItem): OwnUnit => ownUnitOf(i, draft.units[i.id], guessed(i));
  // Nothing usual is no guess.
  const guessOf = (i: OwnItem) => usualIn(i, guessed(i), unitOf(i)) || undefined;
  const starOf = (i: OwnItem) => stars[i.id] ?? i.starred ?? false;

  // Saved by the piece, and sold only by the box since: whole boxes of it.
  useEffect(() => {
    if (!ready) return;
    const gone = items.filter(
      (i) => i.unit === 'box' && !i.alsoByPiece && draft.units[i.id] === 'piece' && qty[i.id],
    );
    if (gone.length)
      set(
        gone.map((i) => ({
          item: named(i, 'box'),
          n: switchedOwn(qty[i.id]!, 'box', i.unitsPerBox),
          unit: 'box' as const,
        })),
      );
  }, [ready, items, qty, draft.units, set]);

  const lines: OwnLine[] = items
    .filter((i) => qty[i.id])
    .map((item) => ({ item, quantity: qty[item.id]!, unit: unitOf(item) }));
  const { total, unpriced } = sumOf(lines);
  const usuals = items.flatMap((i) => {
    const n = guessOf(i);
    return n ? [{ item: named(i, unitOf(i)), n, unit: unitOf(i) }] : [];
  });
  const found = useMemo(() => findOwn(items, q), [items, q]);
  const cats = categoryCounts(s.categories ?? [], found);
  const starCount = items.filter(starOf).length;
  const shown = found
    .filter((i) => inCategory(cat, i) && (!onlyStarred || !starCount || starOf(i)))
    .sort((a, b) => Number(starOf(b)) - Number(starOf(a)));

  // The rows are drawn again only when their own data changes, so they read the latest from here.
  const latest = { qty, unitOf, guessOf, starOf };
  const now = useRef(latest);
  now.current = latest;
  const row = useMemo<OwnRowActions>(
    () => ({
      onQty: (i, n) => {
        const unit = now.current.unitOf(i);
        set([{ item: named(i, unit), n, unit }]);
      },
      onUnit: (i, to) => {
        const n = now.current.qty[i.id];
        if (now.current.unitOf(i) === to) return;
        if (n) set([{ item: named(i, to), n: switchedOwn(n, to, i.unitsPerBox), unit: to }]);
        else setUnit(i.id, to);
      },
      onStar: (i) => {
        const next = !now.current.starOf(i);
        setStars((was) => ({ ...was, [i.id]: next }));
        void api
          .put(`/market/custom-suppliers/${id}/items/${i.id}/star`, { starred: next })
          .catch(() => setStars((was) => ({ ...was, [i.id]: !next })));
      },
      onAccept: (i) => {
        const n = now.current.guessOf(i);
        if (!n) return;
        const unit = now.current.unitOf(i);
        good();
        set([{ item: named(i, unit), n, unit }]);
      },
      onPicture: setViewing,
    }),
    [id, set, setUnit],
  );

  /** The newest order that was not cancelled, filled in as it was. */
  const repeat = () =>
    act.run(async () => {
      const all = await api.get<{ items: OwnOrderSummary[] }>(
        `/market/custom-suppliers/${id}/orders`,
      );
      const newest = all.items.find((o) => o.status !== 'cancelled');
      if (!newest) return setRepeated(t('No earlier order to repeat.'));
      const o = await api.get<OwnOrder>(`/market/custom-supplier-orders/${newest.id}`);
      const was = new Map(o.lines.map((l) => [l.itemId, l]));
      set(
        items.flatMap((i) => {
          const l = was.get(i.id);
          if (l) return [{ item: named(i, l.unit), n: l.quantity, unit: l.unit }];
          return qty[i.id] ? [{ item: named(i, unitOf(i)), n: 0 }] : [];
        }),
      );
      setRepeated(t('Filled in from order #{n}.', { n: o.number }));
    });
  const invoice = (o: OwnOrder) => {
    setReviewing(false);
    setPlaced(null);
    go(`/app/suppliers/own/${id}/orders/${o.id}`);
  };

  const listHead = (
    <View style={{ gap: 12, paddingBottom: 12 }}>
      {head}
      {last ? (
        <Notice kind="ok" testID="order-said">
          <Txt size={14} w={600} color={C.ok}>
            {t('Order placed.')} {t('Order #{n}', { n: last.number })}
          </Txt>
          <LinkBtn label={t('See invoice')} onPress={() => invoice(last)} />
        </Notice>
      ) : null}
      {items.length ? (
        <>
          <SearchBox
            value={q}
            onChange={(v) => {
              // A new search looks in every category.
              if (!q) setCat('');
              setQ(v);
            }}
            placeholder={t('Search this list by name or barcode')}
            label={t('Search this list by name or barcode')}
            testID="catalog-search"
          />
          <SavedNote at={savedAt} />
          <Row wrap>
            <Btn
              small
              kind="ghost"
              label={t('Repeat last order')}
              busy={act.busy}
              disabled={!ready}
              onPress={() => void repeat()}
              testID="repeat-last"
            />
            {repeated ? <Muted>{repeated}</Muted> : null}
          </Row>
          <ErrorNote error={act.error} />
        </>
      ) : null}
      {usuals.length && !q ? <UsualBar n={usuals.length} onAll={() => set(usuals)} /> : null}
      {cats.length ? (
        <Chips
          slide
          items={[
            { id: '', label: `${t('All')} ${found.length}` },
            ...cats.map((c) => ({
              id: c.id,
              label: `${c.name ?? t('Other')} ${c.n}`,
              testID: 'cat',
            })),
          ]}
          on={[cat]}
          onPress={(x) => setCat((was) => (was === x ? '' : x))}
        />
      ) : null}
      {starCount ? (
        <Chips
          slide
          items={[
            { id: 'all', label: t('All') },
            { id: 'starred', label: `★ ${t('Starred ({n})', { n: starCount })}` },
          ]}
          on={[onlyStarred ? 'starred' : 'all']}
          onPress={(x) => setOnlyStarred(x === 'starred')}
        />
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        testID="own-catalog"
        data={shown}
        extraData={[qty, draft.units, stars, guesses, ready]}
        keyExtractor={(i) => i.id}
        style={{ backgroundColor: C.paper }}
        contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: bottom + 76 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        initialNumToRender={6}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => void reload()} />}
        ListHeaderComponent={listHead}
        renderItem={({ item }) => (
          <OwnRow
            i={item}
            n={qty[item.id] ?? 0}
            unit={unitOf(item)}
            guess={guessOf(item)}
            starred={starOf(item)}
            act={row}
          />
        )}
        ListEmptyComponent={
          items.length ? (
            <Muted center style={{ padding: 24 }}>
              {t('No items match.')}
            </Muted>
          ) : (
            <Card>
              <Txt>{t('No items yet. Add what you buy here, then order it.')}</Txt>
              <Btn
                label={t('Add items')}
                onPress={() => go(`/app/suppliers/own/${id}`)}
                testID="add-items"
              />
            </Card>
          )
        }
      />
      {lines.length && !reviewing ? (
        <ReviewPill
          n={lines.length}
          total={total}
          bottom={bottom}
          onPress={() => setReviewing(true)}
        />
      ) : null}
      <OwnReview
        open={reviewing}
        s={s}
        draft={draft}
        lines={lines}
        placed={placed}
        onPlaced={(o) => {
          setPlaced(o);
          setLast(o);
        }}
        onClose={() => {
          setReviewing(false);
          setPlaced(null);
        }}
        onInvoice={invoice}
      />
      <LeaveSheet
        draft={draft}
        at={leave}
        n={lines.length}
        total={lines.length && unpriced === lines.length ? null : total}
      />
      {viewing?.imageUrl ? (
        <Viewer name={viewing.name} urls={[viewing.imageUrl]} onClose={() => setViewing(null)} />
      ) : null}
    </View>
  );
}
