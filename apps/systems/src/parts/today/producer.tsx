import { type ReactNode, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  Btn,
  C,
  Card,
  count,
  Empty,
  everyWhileInFront,
  H2,
  Icon,
  LinkBtn,
  ListRow,
  Loaded,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useLoad,
  when,
} from '@manorg/app-native';
import { useAgain } from '../../lib/again';
import { dayText, recentDay, seoulDay, seoulTime } from '../../lib/days';
import { useOpen } from '../../lib/open';
import { flagLine, hoursText } from '../../lib/shift-text';
import {
  DELIVERY_STAGE,
  type EmployeeDay,
  type Flag,
  type IngredientOrder,
  ingredientsNow,
  type ProducerDay,
  waitingTiles,
} from '../../shared';
import { OrdersBoard } from '../making/board';

/** Reads again every half minute while the app is in front, and on coming back to the page. */
function useFresh(reload: () => Promise<void>, ms = 30_000) {
  useAgain(reload);
  useEffect(() => everyWhileInFront(ms, () => void reload()), [ms, reload]);
}

interface DeliveryRow {
  id: string;
  contractor: { id: string; name: string };
  status: string;
  windowStart: string | null;
  windowEnd: string | null;
}
interface MadeRow {
  productId: string;
  name: string;
  quantity: number;
}

/** A producer's day for an admin: what waits, who works, what to make, what goes out. */
export function ProducerAdminDay() {
  const day = useLoad<ProducerDay>('/dashboard/today');
  useFresh(day.reload);
  return (
    <>
      <Loaded state={day}>{(d) => <Tiles day={d} />}</Loaded>
      <H2>{t('Orders due next')}</H2>
      <OrdersBoard />
      {day.data ? <Rest day={day.data} /> : null}
    </>
  );
}

function Tiles({ day }: { day: ProducerDay }) {
  const go = useOpen();
  const [people, setPeople] = useState(false);
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} testID="producer-tiles">
        <Tile
          n={day.onShift.length}
          label={t('On shift now')}
          open={people}
          onPress={() => setPeople(!people)}
          testID="tile-on-shift"
        />
        {waitingTiles(day.waiting, true).map((x) => (
          <Tile
            key={x.href}
            n={x.n}
            label={t(x.label)}
            mark={x.alert}
            onPress={() => go(x.href)}
            testID="tile-waiting"
          />
        ))}
      </View>
      {people ? (
        <Block title={t('On shift now')} testID="on-shift-now">
          {day.onShift.length ? (
            day.onShift.map((p, i) => {
              const from = p.startedAt ? seoulDay(p.startedAt) : day.today;
              return (
                <ListRow key={p.employee?.id ?? i} first={!i}>
                  <View style={{ flex: 1 }}>
                    <Txt w={700}>{p.employee?.name}</Txt>
                    <Muted>
                      {[
                        p.startedAt
                          ? `${from === day.today ? '' : `${recentDay(from)} `}${seoulTime(p.startedAt)}`
                          : null,
                        hoursText(p.workedMinutes ?? 0),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Muted>
                  </View>
                  <Pill
                    kind={p.status === 'working' ? 'ok' : 'warn'}
                    label={p.status === 'working' ? t('Working') : t('Paused')}
                  />
                </ListRow>
              );
            })
          ) : (
            <Empty>{t('Nobody is on shift.')}</Empty>
          )}
          <View style={{ paddingHorizontal: 14 }}>
            <LinkBtn label={t('Open Shifts')} onPress={() => go('/app/shifts')} />
          </View>
        </Block>
      ) : null}
      {day.flags.length ? (
        <Block title={t('Needs a look')} testID="needs-a-look">
          {day.flags.map((f, i) => (
            <ListRow key={f.employee?.id ?? i} first={!i} onPress={() => go('/app/shifts')}>
              <View style={{ flex: 1, gap: 4 }}>
                <Txt w={700}>{f.employee?.name}</Txt>
                <Row gap={6} wrap>
                  {(f.flags ?? []).map((x) => (
                    <Pill key={x.code} kind="bad" label={flagLine(x as Flag)} />
                  ))}
                </Row>
              </View>
              <Icon name="right" size={18} color={C.muted} />
            </ListRow>
          ))}
        </Block>
      ) : null}
    </>
  );
}

/** One number that waits; the red mark says how many of them are most urgent. */
function Tile({
  n,
  label,
  mark,
  open,
  onPress,
  testID,
}: {
  n: number;
  label: string;
  mark?: number;
  open?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={open === undefined ? undefined : { expanded: open }}
      accessibilityLabel={`${label}: ${n}${mark ? `, ${t('{n} to buy', { n: mark })}` : ''}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: '46%',
        minHeight: 60,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 16,
        borderWidth: 1.5,
        borderColor: open ? C.main : mark ? C.red : C.line,
        backgroundColor: pressed ? C.mainSoft : C.card,
      })}
    >
      <Txt size={24} w={800} color={n ? C.ink : C.muted} maxFontSizeMultiplier={1.2}>
        {n}
      </Txt>
      <Txt size={13} color={C.muted} style={{ flex: 1 }} numberOfLines={3}>
        {label}
      </Txt>
      {mark ? (
        <View
          style={{
            position: 'absolute',
            top: -7,
            right: -5,
            minWidth: 22,
            height: 22,
            borderRadius: 11,
            paddingHorizontal: 6,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: C.red,
          }}
        >
          <Txt size={12} w={800} color={C.card} maxFontSizeMultiplier={1}>
            {mark}
          </Txt>
        </View>
      ) : null}
    </Pressable>
  );
}

function Rest({ day }: { day: ProducerDay }) {
  const go = useOpen();
  const deliveries = day.deliveriesToday as unknown as DeliveryRow[];
  const made = day.outputTotals as unknown as MadeRow[];
  return (
    <>
      <Block title={t('Deliveries today')} testID="deliveries-today">
        {deliveries.length ? (
          deliveries.map((d, i) => {
            const [label, tone] = DELIVERY_STAGE[d.status] ?? [d.status, 'grey'];
            return (
              <ListRow
                key={d.id}
                first={!i}
                onPress={() =>
                  go(`/app/deliveries?contractor=${d.contractor.id}&date=${day.today}`)
                }
              >
                <View style={{ flex: 1 }}>
                  <Txt w={700}>{d.contractor.name}</Txt>
                  {d.windowStart ? (
                    <Muted>
                      {`${seoulTime(d.windowStart)}–${d.windowEnd ? seoulTime(d.windowEnd) : ''}`}
                    </Muted>
                  ) : null}
                </View>
                <Pill kind={tone} label={t(label)} />
              </ListRow>
            );
          })
        ) : (
          <Empty>{t('No deliveries started today.')}</Empty>
        )}
      </Block>
      <Block title={t('Output today')} testID="output-today">
        <Made rows={made.map((m) => ({ key: m.productId, name: m.name, n: m.quantity }))} />
        {made.length ? null : <Empty>{t('No output logged yet today.')}</Empty>}
      </Block>
    </>
  );
}

/** A producer's day for an employee, under the punch card: ingredients, orders, own output. */
export function ProducerEmployeeDay() {
  const go = useOpen();
  const day = useLoad<EmployeeDay>('/dashboard/home');
  useFresh(day.reload);
  const output = day.data?.output;
  const lines = output
    ? [
        ...output.personal.map((l) => ({ key: l.productId, name: l.name, n: l.quantity })),
        ...output.team.map((l) => ({
          key: `${l.team.id}${l.productId}`,
          name: l.name,
          team: l.team.name,
          n: l.quantity,
        })),
      ]
    : [];
  return (
    <>
      <IngredientsNow />
      {day.data?.myOrders ? (
        <>
          <H2>{t('Orders due next')}</H2>
          <OrdersBoard />
        </>
      ) : null}
      <Block
        title={t('My output today')}
        link={t('Log output')}
        onLink={() => go('/app/output')}
        testID="my-output"
      >
        <Loaded state={day}>
          {() =>
            lines.length ? <Made rows={lines} /> : <Empty>{t('Nothing logged yet today.')}</Empty>
          }
        </Loaded>
      </Block>
    </>
  );
}

const Made = ({ rows }: { rows: { key: string; name: string; team?: string; n: number }[] }) => (
  <>
    {rows.map((r, i) => (
      <ListRow key={r.key} first={!i}>
        <View style={{ flex: 1 }}>
          <Txt>{r.name}</Txt>
          {r.team ? <Muted>{r.team}</Muted> : null}
        </View>
        <Txt w={800}>{r.n}</Txt>
      </ListRow>
    ))}
  </>
);

const SHOWN = 5;

/** What arrived and can be used now comes first: it matters most to the people who bake. */
function IngredientsNow() {
  const go = useOpen();
  const orders = useLoad<{ items: IngredientOrder[] }>('/ingredient-orders');
  useFresh(orders.reload, 60_000);
  if (!orders.data) return null;
  const { arrived, onTheWay, toBuy } = ingredientsNow(orders.data.items, Date.now());
  const all = () => go('/app/ingredient-orders');
  const line = (o: IngredientOrder, i: number, end: ReactNode) => (
    <ListRow key={o.id} first={!i} onPress={() => go(`/app/ingredient-orders#io-${o.id}`)}>
      <View style={{ flex: 1 }}>
        <Txt w={700}>{o.ingredient.name}</Txt>
        <Muted>
          {`${count(o.quantity, 'pack')} · ${o.ingredient.packQuantity} ${o.ingredient.packUnit}`}
        </Muted>
      </View>
      {end}
    </ListRow>
  );
  return (
    <Block title={t('Ingredients')} link={t('All')} onLink={all} testID="home-ingredients">
      <Row gap={6} style={{ paddingHorizontal: 14 }}>
        <Icon name="check" size={16} color={C.ok} />
        <Txt size={14} w={700} color={C.ok}>
          {t('Arrived · ready to use')}
        </Txt>
      </Row>
      {arrived.length ? (
        <View>
          {arrived
            .slice(0, SHOWN)
            .map((o, i) => line(o, i, <Muted>{o.checkedAt ? when(o.checkedAt) : ''}</Muted>))}
        </View>
      ) : (
        <Muted style={{ paddingHorizontal: 14 }}>{t('Nothing arrived in the last 3 days.')}</Muted>
      )}
      {onTheWay.length ? (
        <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}>
          <Txt size={14} w={700} style={{ paddingHorizontal: 14 }}>
            {t('Bought · on the way')}
          </Txt>
          {onTheWay.slice(0, SHOWN).map((o, i) =>
            line(
              o,
              i,
              <Txt size={14} w={700} color={C.main}>
                {t('Check it in')}
              </Txt>,
            ),
          )}
        </View>
      ) : null}
      <View style={{ paddingHorizontal: 14, paddingBottom: 8, gap: 8 }}>
        {toBuy ? <Muted>{t('{n} asked for, not bought yet', { n: toBuy })}</Muted> : null}
        <Btn
          kind="ghost"
          icon="plus"
          label={t('Order an ingredient')}
          onPress={() => go('/app/ingredients')}
          testID="order-ingredient"
        />
      </View>
    </Block>
  );
}

interface Hours {
  people: {
    minutes: number;
    daysWorked: number;
    unfinished: number;
    days: { date: string; minutes: number }[];
  }[];
}

/** This month's worked hours and the last few days. */
export function MyHours() {
  const go = useOpen();
  const hours = useLoad<Hours>('/work-hours');
  useAgain(hours.reload);
  const me = hours.data?.people[0];
  if (!me) return null;
  const recent = [...me.days].reverse().slice(0, 3);
  return (
    <Block
      title={t('My hours')}
      link={t('By day and month')}
      onLink={() => go('/app/hours')}
      testID="my-hours"
    >
      <Row between style={{ paddingHorizontal: 14 }}>
        <Txt>{t('This month')}</Txt>
        <Txt w={800}>{`${hoursText(me.minutes)} · ${count(me.daysWorked, 'day')}`}</Txt>
      </Row>
      {recent.length ? (
        <View>
          {recent.map((d) => (
            <ListRow key={d.date}>
              <Muted style={{ flex: 1 }}>{dayText(d.date)}</Muted>
              <Txt w={700}>{hoursText(d.minutes)}</Txt>
            </ListRow>
          ))}
        </View>
      ) : (
        <Muted style={{ paddingHorizontal: 14 }}>{t('No finished shifts this month.')}</Muted>
      )}
      {me.unfinished ? (
        <Txt size={14} color={C.red} style={{ paddingHorizontal: 14, paddingBottom: 8 }}>
          {me.unfinished === 1
            ? t('1 shift not ended yet: it counts once ended.')
            : t('{n} shifts not ended yet: they count once ended.', { n: me.unfinished })}
        </Txt>
      ) : null}
    </Block>
  );
}

/** A card whose rows go from edge to edge, with its name and a link on top. */
function Block({
  title,
  link,
  onLink,
  testID,
  children,
}: {
  title: string;
  link?: string;
  onLink?: () => void;
  testID?: string;
  children: ReactNode;
}) {
  return (
    <Card testID={testID} style={{ paddingHorizontal: 0, paddingBottom: 6 }}>
      <Row between style={{ paddingHorizontal: 14 }}>
        <View style={{ flex: 1 }}>
          <H2>{title}</H2>
        </View>
        {link && onLink ? <LinkBtn label={link} onPress={onLink} /> : null}
      </Row>
      {children}
    </Card>
  );
}
