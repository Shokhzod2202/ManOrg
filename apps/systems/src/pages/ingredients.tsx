import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  count,
  Empty,
  ErrorNote,
  Field,
  good,
  H1,
  H2,
  LinkBtn,
  Loaded,
  Muted,
  Notice,
  Page,
  Pill,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  useLoad,
  when,
  won,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { useAgain } from '../lib/again';
import { seoulDate } from '../lib/days';
import { useOpen } from '../lib/open';
import { useOrg, useSession } from '../lib/session';
import { weekdayName } from '../lib/shift-text';
import { IngredientEditor } from '../parts/making/ingredient-editor';
import { PlaceChip } from '../parts/making/places';
import { NumberBox } from '../parts/number-box';
import { PickField, PickSheet } from '../parts/pick-item';
import {
  filterChoices,
  filterIngredients,
  type IngredientFilter,
  type IngredientSort,
  mark,
  sortIngredients,
} from '../shared';
import type { PageProps } from './props';

type Ingredient = Schemas['Ingredient'];
type IngOrder = Schemas['IngredientOrder'];

const SORTS: [IngredientSort, string][] = [
  ['due', mark('To order first')],
  ['name', mark('A to Z')],
  ['day', mark('By order day')],
  ['place', mark('By place')],
  ['price', mark('Price, highest first')],
];
const NONE: Omit<IngredientFilter, 'q'> = { places: [], who: '', day: '' };

/** What the bakery buys: anyone asks for a pack; admins keep the list, the prices and the places. */
export function Ingredients({ bottom, inTab }: PageProps) {
  const admin = useOrg().role === 'admin';
  const { me } = useSession();
  const go = useOpen();
  const list = useLoad<{ items: Ingredient[] }>('/ingredients');
  // Not bought yet, so asking again changes the amount instead.
  const asked = useLoad<{ items: IngOrder[] }>('/ingredient-orders?status=requested');
  useAgain(asked.reload);
  const open = new Map((asked.data?.items ?? []).map((o) => [o.ingredient.id, o]));
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<IngredientSort>('due');
  const [filter, setFilter] = useState(NONE);
  const [sheet, setSheet] = useState<'sort' | 'filter' | null>(null);
  const [asking, setAsking] = useState<Ingredient | null>(null);
  const [editing, setEditing] = useState<Ingredient | 'new' | null>(null);
  const [prices, setPrices] = useState<Ingredient | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const reload = () => {
    void list.reload();
    void asked.reload();
  };
  const active = filter.places.length + (filter.who ? 1 : 0) + (filter.day ? 1 : 0);
  return (
    <Page
      bottom={bottom}
      testID="ingredients"
      refresh={<RefreshControl refreshing={false} onRefresh={reload} />}
    >
      {inTab ? <H1>{t('Ingredients')}</H1> : null}
      {admin ? (
        <Btn
          kind="ghost"
          icon="plus"
          label={t('New ingredient')}
          onPress={() => setEditing('new')}
          testID="new-ingredient"
        />
      ) : null}
      {msg ? (
        <Notice kind="ok" testID="done">
          {msg}
        </Notice>
      ) : null}
      <Loaded state={list} isEmpty={(d) => !d.items.length} empty={t('No ingredients yet.')}>
        {(d) => {
          const today = new Date(`${seoulDate()}T00:00:00Z`).getUTCDay();
          const items = sortIngredients(
            filterIngredients(d.items, { ...filter, q }, me?.id),
            sort,
            today,
          );
          return (
            <>
              <Field
                label={t('Search ingredients or places')}
                value={q}
                onChangeText={setQ}
                autoCorrect={false}
                testID="ingredient-search"
              />
              <Row>
                <Btn
                  small
                  kind="ghost"
                  style={{ flex: 2 }}
                  icon="down"
                  label={t(SORTS.find(([id]) => id === sort)![1])}
                  onPress={() => setSheet('sort')}
                  testID="ingredient-sort"
                />
                <Btn
                  small
                  kind={active ? 'primary' : 'ghost'}
                  style={{ flex: 1 }}
                  label={active ? t('Filter ({n})', { n: active }) : t('Filter')}
                  onPress={() => setSheet('filter')}
                  testID="ingredient-filter"
                />
              </Row>
              {q.trim() || active ? (
                <Row between>
                  <Muted>
                    {t('{n} of {m} ingredients', { n: items.length, m: d.items.length })}
                  </Muted>
                  {active ? (
                    <LinkBtn label={t('Clear filters')} onPress={() => setFilter(NONE)} />
                  ) : null}
                </Row>
              ) : null}
              {items.length ? null : (
                <Card>
                  <Empty>{t('No ingredient matches.')}</Empty>
                </Card>
              )}
              {items.map((i) => (
                <OneIngredient
                  key={i.id}
                  ing={i}
                  asked={open.get(i.id)}
                  onAsked={(id) => go(`/app/ingredient-orders#io-${id}`)}
                  onOrder={() => setAsking(i)}
                  onEdit={admin ? () => setEditing(i) : undefined}
                  onPrices={i.packPrice != null ? () => setPrices(i) : undefined}
                />
              ))}
              <PickSheet
                open={sheet === 'sort'}
                title={t('Sort')}
                items={SORTS.map(([id, name]) => ({ id, name: t(name) }))}
                chosen={sort}
                onPick={(p) => {
                  setSort(p.id as IngredientSort);
                  setSheet(null);
                }}
                onClose={() => setSheet(null)}
              />
              <Sheet
                open={sheet === 'filter'}
                onClose={() => setSheet(null)}
                testID="ingredient-filters"
              >
                <Filters all={d.items} filter={filter} onFilter={setFilter} />
                <Btn label={t('Show')} onPress={() => setSheet(null)} testID="filter-show" />
              </Sheet>
            </>
          );
        }}
      </Loaded>
      <Sheet open={asking !== null} onClose={() => setAsking(null)} testID="ask-sheet">
        {asking ? (
          <Ask
            key={asking.id}
            ing={asking}
            asked={open.get(asking.id)}
            onClose={() => setAsking(null)}
            onDone={(text) => {
              setAsking(null);
              setMsg(`${asking.name}: ${text}`);
              reload();
            }}
          />
        ) : null}
      </Sheet>
      <Sheet open={editing !== null} onClose={() => setEditing(null)} testID="ingredient-sheet">
        {editing ? (
          <IngredientEditor
            key={editing === 'new' ? 'new' : editing.id}
            ing={editing === 'new' ? null : editing}
            onClose={() => setEditing(null)}
            onPlaces={() => void list.reload()}
            onDone={(text) => {
              setEditing(null);
              setMsg(text);
              reload();
            }}
          />
        ) : null}
      </Sheet>
      <Sheet open={prices !== null} onClose={() => setPrices(null)} testID="price-history">
        {prices ? <Prices ing={prices} /> : null}
      </Sheet>
    </Page>
  );
}

function OneIngredient({
  ing,
  asked,
  onAsked,
  onOrder,
  onEdit,
  onPrices,
}: {
  ing: Ingredient;
  asked?: IngOrder;
  onAsked: (id: string) => void;
  onOrder: () => void;
  onEdit?: () => void;
  onPrices?: () => void;
}) {
  return (
    <Card testID="ingredient">
      <Row between style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt w={800} size={17}>
            {ing.name}
          </Txt>
          <Muted>
            {[
              t('{qty} {unit} per pack', { qty: ing.packQuantity, unit: ing.packUnit }),
              ing.orderSchedule
                ? t('order {day} by {time}', {
                    day: weekdayName(ing.orderSchedule.weekday),
                    time: ing.orderSchedule.time,
                  })
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Muted>
          {ing.wasteQuantity ? (
            <Muted>
              {t('{waste} {unit} thrown away, {usable} {unit} usable', {
                waste: ing.wasteQuantity,
                usable: ing.usableQuantity,
                unit: ing.packUnit,
              })}
            </Muted>
          ) : null}
        </View>
        {ing.packPrice != null ? (
          <View style={{ alignItems: 'flex-end' }}>
            <Txt w={800} size={16}>
              {won(ing.packPrice)}
            </Txt>
            {onPrices ? <LinkBtn label={t('Price history')} onPress={onPrices} /> : null}
          </View>
        ) : null}
      </Row>
      <Row gap={6} wrap>
        {ing.sources.map((s) => (
          <PlaceChip key={s.id} s={s} />
        ))}
        {ing.dueToday ? <Pill kind="warn" label={t('Order today')} /> : null}
        {ing.isMyResponsibility ? <Pill label={t('You order this')} /> : null}
      </Row>
      <Muted>
        {t('Ordered by: {names}', {
          names: ing.responsibleEmployees.map((p) => p.name).join(', ') || t('nobody yet'),
        })}
      </Muted>
      {asked ? (
        <LinkBtn
          color={C.goldInk}
          label={
            asked.quantity === 1
              ? t('Asked: 1 pack, not bought yet')
              : t('Asked: {n} packs, not bought yet', { n: asked.quantity })
          }
          onPress={() => onAsked(asked.id)}
        />
      ) : null}
      <Row>
        <Btn
          small
          style={{ flex: 1 }}
          label={asked ? t('Change amount') : t('Ask to order')}
          onPress={onOrder}
          testID="ask-order"
        />
        {onEdit ? (
          <Btn
            small
            kind="ghost"
            style={{ flex: 1 }}
            icon="edit"
            label={t('Edit')}
            onPress={onEdit}
            testID="edit-ingredient"
          />
        ) : null}
      </Row>
    </Card>
  );
}

function Filters({
  all,
  filter,
  onFilter,
}: {
  all: Ingredient[];
  filter: typeof NONE;
  onFilter: (f: typeof NONE) => void;
}) {
  const { places, people } = filterChoices(all);
  const [picking, setPicking] = useState<'who' | 'day' | null>(null);
  const whoItems = [
    { id: '', name: t('Anyone orders it') },
    { id: 'me', name: t('I order it') },
    { id: 'none', name: t('Nobody orders it yet') },
    ...people,
  ];
  const dayItems = [
    { id: '', name: t('Any order day') },
    { id: 'today', name: t('Order today') },
    ...[1, 2, 3, 4, 5, 6, 0].map((d) => ({ id: String(d), name: weekdayName(d) })),
    { id: 'none', name: t('No fixed day') },
  ];
  const nameOf = (list: { id: string; name: string }[], id: string) =>
    list.find((x) => x.id === id)?.name ?? '';
  return (
    <View style={{ gap: 12 }}>
      <H2>{t('Filter')}</H2>
      <Row gap={8} wrap>
        {places.map((s) => (
          <PlaceChip
            key={s.id}
            s={s}
            on={filter.places.includes(s.id)}
            onPress={() =>
              onFilter({
                ...filter,
                places: filter.places.includes(s.id)
                  ? filter.places.filter((x) => x !== s.id)
                  : [...filter.places, s.id],
              })
            }
          />
        ))}
      </Row>
      <PickField
        label={t('Who orders it')}
        value={nameOf(whoItems, filter.who)}
        onPress={() => setPicking('who')}
        testID="filter-who"
      />
      <PickField
        label={t('Order day')}
        value={nameOf(dayItems, filter.day)}
        onPress={() => setPicking('day')}
        testID="filter-day"
      />
      <PickSheet
        open={picking !== null}
        title={picking === 'who' ? t('Who orders it') : t('Order day')}
        items={picking === 'who' ? whoItems : dayItems}
        chosen={picking === 'who' ? filter.who : filter.day}
        onPick={(p) => {
          onFilter(picking === 'who' ? { ...filter, who: p.id } : { ...filter, day: p.id });
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    </View>
  );
}

/** How many packs, for the admins to buy; asked before, it changes that order. */
function Ask({
  ing,
  asked,
  onClose,
  onDone,
}: {
  ing: Ingredient;
  asked?: IngOrder;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const [packs, setPacks] = useState(asked?.quantity ?? 1);
  const [note, setNote] = useState(asked?.note ?? '');
  const act = useAction();
  const text = note.trim();
  const send = () =>
    act.run(async () => {
      if (asked)
        await api.patch(`/ingredient-orders/${asked.id}`, { quantity: packs, note: text || null });
      else
        await api.post('/ingredient-orders', {
          ingredientId: ing.id,
          quantity: packs,
          ...(text ? { note: text } : {}),
        });
      good();
      onDone(asked ? t('Amount changed.') : t('Sent to the admins.'));
    });
  return (
    <View style={{ gap: 12 }}>
      <H2>{ing.name}</H2>
      <Row between>
        <View style={{ flex: 1 }}>
          <Txt w={600}>{t('Packs')}</Txt>
          <Muted>{t('{qty} {unit} per pack', { qty: ing.packQuantity, unit: ing.packUnit })}</Muted>
        </View>
        <NumberBox label={t('Packs')} value={packs} onChange={setPacks} testID="ask-packs" />
      </Row>
      <Field
        label={t('Note (optional)')}
        value={note}
        onChangeText={setNote}
        maxLength={500}
        testID="ask-note"
      />
      <ErrorNote error={act.error} />
      <Btn
        label={asked ? t('Save') : `${t('Send')} · ${count(packs, 'pack')}`}
        busy={act.busy}
        disabled={
          packs < 1 ||
          (asked !== undefined && packs === asked.quantity && text === (asked.note ?? ''))
        }
        onPress={() => void send()}
        testID="ask-send"
      />
      <Btn kind="ghost" label={t('Cancel')} onPress={onClose} />
    </View>
  );
}

function Prices({ ing }: { ing: Ingredient }) {
  const list = useLoad<{ items: { id: string; packPrice: number; effectiveFrom: string }[] }>(
    `/ingredients/${ing.id}/prices`,
  );
  return (
    <View style={{ gap: 10 }}>
      <H2>{t('Price history')}</H2>
      <Muted>{ing.name}</Muted>
      <Loaded state={list}>
        {(d) => (
          <>
            {d.items.map((p) => (
              <Row
                key={p.id}
                between
                style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }}
              >
                <Txt style={{ flex: 1 }}>{when(p.effectiveFrom)}</Txt>
                <Txt w={800}>{won(p.packPrice)}</Txt>
              </Row>
            ))}
          </>
        )}
      </Loaded>
    </View>
  );
}
