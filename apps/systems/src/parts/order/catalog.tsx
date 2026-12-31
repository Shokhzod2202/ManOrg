import { useFocusEffect, usePreventRemove } from 'expo-router';
import { type ReactElement, useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import {
  api,
  Btn,
  C,
  ErrorNote,
  good,
  H2,
  Icon,
  LinkBtn,
  Loaded,
  Muted,
  Notice,
  SavedNote,
  Sheet,
  Spinner,
  t,
  Txt,
  useLoad,
  won,
} from '@manorg/app-native';
import { useOrderDraft } from '../../lib/order-draft';
import { type SentChange, sentText, usePlaced } from '../../lib/placed';
import { useOpen } from '../../lib/open';
import { useSession } from '../../lib/session';
import { dayLabel, type Supplier } from '../../lib/suppliers';
import {
  categoriesOf,
  matchesSearch,
  orderUnit,
  startUnit,
  switchedItems,
  type Unit,
} from '../../shared';
import { Chips } from '../chips';
import { Viewer } from '../pictures';
import { SearchBox } from '../scan-button';
import { PlacedCard } from './placed';
import { type CatalogItem, ProductRow, type RowActions } from './product-row';
import { type Promoted, PromotedCard } from './promoted';
import { Review } from './review';

interface Catalog {
  items: CatalogItem[];
  promotions?: Promoted[];
}
/** A barcode the list may not carry itself, e.g. a box's: the server is asked. */
const BARCODE = /^\d{8,14}$/;

/**
 * Ordering is the supplier's catalog: search or scan, starred first, a quantity on each product,
 * and a small pill with the total that opens the review. What was picked stays on the phone as it
 * is typed; leaving asks to save it on the truck.
 */
export function OrderCatalog({
  supplier,
  head,
  bottom,
  review = false,
}: {
  supplier: Supplier;
  head: ReactElement;
  bottom: number;
  /** Opens the review once the saved order is there (Place order on the truck). */
  review?: boolean;
}) {
  const id = supplier.organization.id;
  const go = useOpen();
  const { me } = useSession();
  const draft = useOrderDraft(supplier);
  const { qty, ready, set, date } = draft;
  const placed = usePlaced(id, date);
  const [q, setQ] = useState('');
  const code = q.trim();
  const catalog = useLoad<Catalog>(`/market/suppliers/${id}/catalog`);
  const asked = useLoad<Catalog>(
    BARCODE.test(code) ? `/market/suppliers/${id}/catalog?q=${code}` : null,
  );
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [cat, setCat] = useState('');
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const [units, setUnits] = useState<Record<string, Unit>>({});
  const [viewing, setViewing] = useState<CatalogItem | null>(null);
  const [folded, setFolded] = useState(false);
  const [said, setSaid] = useState<{ text: string; invoices?: boolean } | null>(null);
  const [asking, setAsking] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const reviewed = useRef(!review);
  if (!reviewed.current && ready) {
    reviewed.current = true;
    if (draft.lines.length) setReviewing(true);
  }

  // Leaving with picked products asks once: on the truck, thrown away, or stay.
  const leave = useRef<(() => void) | null>(null);
  const [leaving, setLeaving] = useState(false);
  usePreventRemove(draft.dirty && !leaving, ({ repeat }) => {
    leave.current = repeat;
    setAsking(true);
  });
  const goOn = () => {
    setAsking(false);
    setLeaving(true);
    // The guard is off after this drawing.
    setTimeout(() => leave.current?.(), 0);
  };

  // Another page on top (the truck, invoices): saved first, and read again on the way back.
  const { dirty, save, reopen } = draft;
  const onBlur = useRef<() => void>(() => undefined);
  onBlur.current = () => {
    if (dirty && !leaving) void save();
  };
  useFocusEffect(
    useCallback(() => {
      reopen();
      return () => onBlur.current();
    }, [reopen]),
  );

  const smart = me?.preferences?.smartDefaults !== false;
  const usual = useLoad<{ items: { productId: string; quantity: number }[] }>(
    smart && date ? `/market/suppliers/${id}/usual?date=${date}` : null,
  );
  const guesses = useMemo(
    () => new Map(usual.data?.items.map((g) => [g.productId, g.quantity])),
    [usual.data],
  );
  const guessOf = (i: CatalogItem): number | undefined =>
    ready && i.available && qty[i.id] === undefined ? guesses.get(i.id) : undefined;
  const starOf = (i: CatalogItem) => stars[i.id] ?? i.starred;
  const unitOf = (i: CatalogItem): Unit =>
    units[i.id] ?? startUnit(orderUnit(i.caseQuantity, i.sellUnit), i.caseQuantity, qty[i.id]);

  const items = useMemo(() => {
    if (!code) return catalog.data?.items ?? [];
    const found = (catalog.data?.items ?? []).filter(
      (i) => i.barcodes?.includes(code) || matchesSearch(code, [i.name, i.productCode]),
    );
    const more = (asked.data?.items ?? []).filter((i) => !found.some((f) => f.id === i.id));
    return [...found, ...more];
  }, [catalog.data, asked.data, code]);
  const boxOf = (p: string) =>
    catalog.data?.items.find((i) => i.id === p)?.caseQuantity ?? draft.names[p]?.caseQuantity;
  const starredCount = items.filter(starOf).length;
  const cats = useMemo(() => categoriesOf(items), [items]);
  const plain = items.filter((i) => !i.type).length;
  const shown = items
    .filter((i) => !onlyStarred || starOf(i))
    .filter((i) => cat === '' || (cat === 'none' ? !i.type : i.type?.id === cat))
    .sort((a, b) => Number(starOf(b)) - Number(starOf(a)));
  const guessed = (catalog.data?.items ?? []).filter((i) => guessOf(i) !== undefined);

  // The rows are drawn again only when their own data changes, so they read the latest from here.
  const latest = { qty, guessOf, starOf };
  const now = useRef(latest);
  now.current = latest;
  const act = useMemo<RowActions>(
    () => ({
      onQty: (i, n) => set([{ item: i, n }]),
      onUnit: (i, to) => {
        setUnits((was) => ({ ...was, [i.id]: to }));
        const n = now.current.qty[i.id];
        if (n) set([{ item: i, n: switchedItems(n, to, i.caseQuantity) }]);
      },
      onStar: (i) => {
        const next = !now.current.starOf(i);
        setStars((s) => ({ ...s, [i.id]: next }));
        void api
          .put(`/market/suppliers/${id}/catalog/${i.id}/star`, { starred: next })
          .catch(() => setStars((s) => ({ ...s, [i.id]: !next })));
      },
      onAccept: (i) => {
        const n = now.current.guessOf(i);
        if (n === undefined) return;
        good();
        set([{ item: i, n }]);
      },
      onPictures: setViewing,
    }),
    [id, set],
  );

  const sent = useCallback(
    async (r: SentChange, picked: boolean) => {
      setSaid({ text: sentText(r, supplier.organization.name) });
      void placed.reload();
      if (!picked) return;
      setReviewing(false);
      await draft.clear('placed');
    },
    [draft, placed, supplier.organization.name],
  );
  const { reload } = catalog;
  const { order } = placed;

  const listHead = (
    <View style={{ gap: 12, paddingBottom: 12 }}>
      {head}
      {said ? (
        <Notice kind="ok" testID="order-said">
          <Txt size={14} w={600} color={C.ok}>
            {said.text}
          </Txt>
          {said.invoices ? (
            <LinkBtn label={t('See invoices')} onPress={() => go('/app/invoices')} />
          ) : null}
        </Notice>
      ) : null}
      {order && folded ? (
        <Notice testID="placed-folded">
          <Txt size={14} color={C.goldInk}>
            <Txt size={14} w={700} color={C.goldInk}>
              {t('Order is Already Placed!')}
            </Txt>{' '}
            {t('Products you add now go to your order for {day}.', {
              day: dayLabel(order.deliveryDate),
            })}
          </Txt>
          <LinkBtn label={t('Show order')} onPress={() => setFolded(false)} />
        </Notice>
      ) : order ? (
        <PlacedCard
          order={order}
          boxOf={boxOf}
          onAddProducts={() => setFolded(true)}
          onSent={(r) => void sent(r, false)}
        />
      ) : null}
      <SearchBox
        value={q}
        onChange={setQ}
        placeholder={t('Search name, code or barcode')}
        label={t('Search the catalog')}
        testID="catalog-search"
      />
      <SavedNote at={catalog.savedAt} />
      {code
        ? null
        : catalog.data?.promotions?.map((p) => {
            const list = p.productIds
              .map((x) => items.find((i) => i.id === x))
              .filter((i): i is CatalogItem => i !== undefined && i.available);
            return list.length ? (
              <PromotedCard
                key={p.id}
                p={p}
                items={list}
                qty={qty}
                unitOf={unitOf}
                onAdd={(i, n, added) => {
                  set([{ item: i, n }]);
                  void api
                    .post(`/market/suppliers/${id}/promotions/${p.id}/added`, {
                      productId: i.id,
                      quantity: added,
                    })
                    .catch(() => undefined);
                }}
              />
            ) : null;
          })}
      {guessed.length && !code ? (
        <Notice testID="usual-bar">
          <Txt size={14} color={C.goldInk}>
            {t('✨ Grey numbers are what you usually order. ✓ adds one, ✕ skips it.')}
          </Txt>
          <Btn
            small
            style={{ alignSelf: 'flex-start' }}
            label={t('Add all usual ({n})', { n: guessed.length })}
            onPress={() => {
              good();
              set(guessed.map((i) => ({ item: i, n: guessOf(i)! })));
            }}
            testID="usual-all"
          />
        </Notice>
      ) : null}
      {cats.length ? (
        <Chips
          slide
          items={[
            { id: '', label: `${t('All')} ${items.length}` },
            ...cats.map((c) => ({ id: c.id, label: `${c.name} ${c.n}`, testID: 'cat' })),
            ...(plain ? [{ id: 'none', label: `${t('No category')} ${plain}` }] : []),
          ]}
          on={[cat]}
          onPress={(x) => setCat((was) => (was === x ? '' : x))}
        />
      ) : null}
      {starredCount ? (
        <Chips
          slide
          items={[
            { id: 'all', label: t('All') },
            { id: 'starred', label: `★ ${t('Starred ({n})', { n: starredCount })}` },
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
        testID="catalog"
        data={shown}
        extraData={[qty, units, stars, guesses, ready]}
        keyExtractor={(i) => i.id}
        style={{ backgroundColor: C.paper }}
        contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: bottom + 76 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        initialNumToRender={6}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => void reload()} />}
        ListHeaderComponent={listHead}
        renderItem={({ item }) => (
          <ProductRow
            p={item}
            items={qty[item.id] ?? 0}
            unit={unitOf(item)}
            guess={guessOf(item)}
            starred={starOf(item)}
            act={act}
          />
        )}
        ListEmptyComponent={
          !catalog.data ? (
            <Loaded state={catalog}>{() => null}</Loaded>
          ) : code && asked.loading && BARCODE.test(code) ? (
            <Spinner />
          ) : (
            <Muted center style={{ padding: 24 }}>
              {code
                ? t('No products match.')
                : catalog.data.items.length
                  ? t('No products here.')
                  : t('This supplier has no products yet.')}
            </Muted>
          )
        }
      />
      {draft.lines.length && !reviewing ? (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: bottom - 10,
            alignItems: 'center',
          }}
        >
          <Pressable
            testID="review-open"
            accessibilityRole="button"
            accessibilityLabel={t('Review order')}
            onPress={() => setReviewing(true)}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              minHeight: 52,
              paddingHorizontal: 16,
              borderRadius: 26,
              backgroundColor: C.main,
              opacity: pressed ? 0.85 : 1,
              elevation: 6,
              shadowColor: '#101828',
              shadowOpacity: 0.25,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: 4 },
            })}
          >
            <View
              style={{
                minWidth: 26,
                height: 26,
                borderRadius: 13,
                paddingHorizontal: 6,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: C.onMain,
              }}
            >
              <Txt size={13} w={800} color={C.main}>
                {draft.lines.length}
              </Txt>
            </View>
            <Txt w={800} color={C.onMain}>
              {won(draft.total)}
            </Txt>
            <Txt w={700} color={C.onMain}>
              {t('Review')}
            </Txt>
            <Icon name="right" size={16} color={C.onMain} />
          </Pressable>
        </View>
      ) : null}
      <Review
        open={reviewing}
        supplier={supplier}
        draft={draft}
        units={units}
        boxOf={boxOf}
        placed={placed}
        onClose={() => setReviewing(false)}
        onRefused={() => void placed.reload()}
        onPlaced={() => {
          setReviewing(false);
          setSaid({ text: t('Order placed.'), invoices: true });
          void placed.reload();
        }}
        onSent={(r) => void sent(r, true)}
      />
      <Sheet open={asking} onClose={() => setAsking(false)} testID="leave-order">
        <H2>{t('Save this order?')}</H2>
        <Txt>{t('{n} lines · {total}', { n: draft.lines.length, total: won(draft.total) })}</Txt>
        <ErrorNote error={draft.error} />
        <Btn
          icon="truckOpen"
          label={t('Save on truck')}
          busy={draft.busy}
          onPress={() => void draft.save().then((r) => r && goOn())}
          testID="save-truck"
        />
        <Btn
          kind="danger"
          label={t('Discard')}
          disabled={draft.busy}
          onPress={() => void draft.clear('discarded').then((ok) => ok && goOn())}
          testID="discard-order"
        />
        <Btn kind="ghost" label={t('Keep ordering')} onPress={() => setAsking(false)} />
      </Sheet>
      {viewing?.imageUrl ? (
        <Viewer
          name={viewing.name}
          urls={[viewing.imageUrl, ...(viewing.moreImageUrls ?? [])]}
          onClose={() => setViewing(null)}
        />
      ) : null}
    </View>
  );
}
