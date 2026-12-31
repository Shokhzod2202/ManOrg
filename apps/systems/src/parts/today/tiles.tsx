import { type ReactNode, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import {
  C,
  Card,
  count,
  countKey,
  Empty,
  getLocale,
  grouped,
  Icon,
  type IconName,
  LinkBtn,
  ListRow,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useLoad,
  won,
} from '@manorg/app-native';
import { weekdayLetter } from '../../lib/date-words';
import { recentDay, seoulDate } from '../../lib/days';
import { useOpen } from '../../lib/open';
import { shortWon } from '../../lib/short-won';
import {
  DELIVERY_STATUS,
  isOut,
  mark,
  salesOf,
  type SellerOrder,
  type StockStatus,
  stockTile,
  type TodayDelivery,
} from '../../shared';
import { MiniBars, MoneyBar } from './bars';
import { useCountUp, useMoves } from './motion';

type TileId = 'out' | 'orders' | 'stock' | 'sales';

const wait = (s: { data: unknown; error: string | null }) => (s.data ? null : s.error ? '—' : '…');
const short = (n: number) => shortWon(n, getLocale());

/**
 * A distributor's Today: four small tiles, two in a row. A tap opens a tile's details under its
 * row, across the full width; another tap closes them. One open at a time.
 */
export function SellerTiles() {
  const go = useOpen();
  const [open, setOpen] = useState<TileId | null>(null);
  const today = seoulDate();
  const week = Array.from({ length: 7 }, (_, i) => seoulDate(i));
  const past = Array.from({ length: 7 }, (_, i) => seoulDate(i - 6));
  const deliveries = useLoad<{ items: TodayDelivery[] }>(`/deliveries?from=${today}&to=${today}`);
  const orders = useLoad<{ items: SellerOrder[] }>(`/orders?from=${today}&to=${seoulDate(7)}`);
  const stock = useLoad<StockStatus>('/market/stock/status');
  const expiring = useLoad<{ items: unknown[] }>('/market/stock/expiring?days=3');
  const sales = useLoad<{ items: TodayDelivery[] }>(
    `/deliveries?from=${seoulDate(-13)}&to=${today}`,
  );
  const money = useLoad<{ totals: { outstanding: number } }>('/finance/summary');

  const out = deliveries.data?.items ?? [];
  const done = out.filter(isOut).length;
  const placed = (orders.data?.items ?? []).filter((o) => o.status === 'placed');
  const perDay = week.map((d) => placed.filter((o) => o.deliveryDate.slice(0, 10) === d).length);
  const sum = stock.data?.summary;
  const tile = sum ? stockTile(sum) : null;
  const sold = salesOf(sales.data?.items ?? [], past);
  const letters = (days: string[]) => days.map(weekdayLetter);
  const face = (id: TileId) => ({
    id,
    open: open === id,
    onPress: () => setOpen(open === id ? null : id),
  });

  return (
    <View style={{ gap: 12 }}>
      <Row gap={12} style={{ alignItems: 'stretch' }}>
        <Tile
          {...face('out')}
          icon="truck"
          title={t('Going out today')}
          figure={wait(deliveries) ?? <Num value={out.length} />}
          sub={
            deliveries.data
              ? out.length
                ? t('{done} of {n} delivered', { done, n: out.length })
                : t('No deliveries today.')
              : ''
          }
          chart={<Ring share={out.length ? done / out.length : 0} />}
        />
        <Tile
          {...face('orders')}
          icon="orders"
          title={t('Orders this week')}
          figure={wait(orders) ?? <Num value={placed.length} />}
          sub={orders.data ? t('next 7 days') : ''}
          chart={<MiniBars values={perDay} labels={letters(week)} lit={0} format={String} />}
        />
      </Row>
      {open === 'out' ? (
        <Panel id="out">
          {out.length ? (
            <Rows>
              {out.map((x, n) => {
                const [label, tone] = DELIVERY_STATUS[x.status] ?? [x.status, 'grey'];
                return (
                  <ListRow
                    key={`${x.provider.id}${x.contractor.id}`}
                    first={!n}
                    onPress={() => go('/app/orders')}
                  >
                    <View style={{ flex: 1 }}>
                      <Txt w={700}>{x.contractor.name}</Txt>
                      <Muted>{count(x.lines.length, 'item')}</Muted>
                    </View>
                    <Pill kind={tone} label={t(label)} />
                  </ListRow>
                );
              })}
            </Rows>
          ) : (
            <Empty>{t('No deliveries today.')}</Empty>
          )}
        </Panel>
      ) : null}
      {open === 'orders' ? (
        <Panel id="orders">
          <MiniBars values={perDay} labels={letters(week)} lit={0} format={String} big />
          {placed.length ? (
            <Rows>
              {placed.slice(0, 6).map((o, n) => (
                <ListRow key={o.id} first={!n} onPress={() => go(`/app/orders/${o.id}`)}>
                  <View style={{ flex: 1 }}>
                    <Txt w={700}>{o.contractor.name}</Txt>
                    <Muted>{`${recentDay(o.deliveryDate)} · ${count(o.lines.length, 'item')}`}</Muted>
                  </View>
                  <Icon name="right" size={20} color={C.muted} />
                </ListRow>
              ))}
            </Rows>
          ) : (
            <Empty>{t('No orders for the next 7 days.')}</Empty>
          )}
        </Panel>
      ) : null}
      <Row gap={12} style={{ alignItems: 'stretch' }}>
        <Tile
          {...face('stock')}
          icon="stock"
          title={t('Stock')}
          figure={wait(stock) ?? <Num value={tile?.worth ?? 0} money />}
          sub={
            sum
              ? tile?.atShelf
                ? t('at shelf prices')
                : t(countKey(sum.inStock, 'item in stock', 'items in stock'), {
                    n: grouped(sum.inStock),
                  })
              : ''
          }
          chart={<Split parts={tile?.parts ?? []} />}
        />
        <Tile
          {...face('sales')}
          icon="chart"
          title={t('Sales')}
          figure={wait(sales) ?? <Num value={sold.now} money />}
          sub={sales.data ? t('last 7 days') : ''}
          delta={sales.data ? sold.change : null}
          chart={<MiniBars values={sold.perDay} labels={letters(past)} lit={6} format={won} />}
        />
      </Row>
      {open === 'stock' && sum && tile ? (
        <Panel id="stock">
          <Big
            text={won(tile.worth)}
            note={tile.atShelf ? t('at shelf prices') : t('at bought prices')}
          />
          <Rows>
            {[
              ...tile.parts,
              {
                label: mark('Expiring in 3 days'),
                n: expiring.data?.items.length ?? 0,
                tone: 'warn' as const,
              },
            ].map((p, n) => (
              <ListRow key={p.label} first={!n} onPress={() => go('/app/inventory')}>
                <View
                  style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: DOT[p.tone] }}
                />
                <Txt style={{ flex: 1 }}>{t(p.label)}</Txt>
                <Txt w={800}>{grouped(p.n)}</Txt>
                <Icon name="right" size={16} color={C.muted} />
              </ListRow>
            ))}
          </Rows>
          {sum.uncostedUnits && !tile.atShelf ? (
            <Muted>
              {t('{n} units without a bought price are left out.', {
                n: grouped(sum.uncostedUnits),
              })}
            </Muted>
          ) : null}
          <LinkBtn label={`${t('Warehouse')} →`} onPress={() => go('/app/inventory')} />
        </Panel>
      ) : null}
      {open === 'sales' ? (
        <Panel id="sales">
          <Big
            text={won(sold.now)}
            note={
              sold.change === null
                ? t('delivered in the last 7 days')
                : t('{change} against the 7 days before', {
                    change: `${sold.change >= 0 ? '+' : ''}${sold.change}%`,
                  })
            }
          />
          <MiniBars
            values={sold.perDay}
            labels={letters(past)}
            lit={6}
            format={(n) => short(n).replace('₩', '')}
            big
          />
          {sold.stores.length ? (
            <>
              <Txt size={14} w={700}>
                {t('Top stores')}
              </Txt>
              {sold.stores.map(([name, v], i) => (
                <MoneyBar
                  key={name}
                  label={name}
                  value={won(v)}
                  share={v / Math.max(1, sold.stores[0]![1])}
                  delay={150 + i * 80}
                  thin
                />
              ))}
            </>
          ) : null}
          <Row between>
            <Txt>{t('Stores owe you')}</Txt>
            <Txt w={800}>
              {money.data ? won(money.data.totals.outstanding) : (wait(money) ?? '')}
            </Txt>
          </Row>
          <LinkBtn label={`${t('Orders and money')} →`} onPress={() => go('/app/orders')} />
        </Panel>
      ) : null}
    </View>
  );
}

const DOT = { ok: '#2f9e55', warn: '#d99a1e', bad: '#d64535' } as const;

function Tile({
  id,
  open,
  onPress,
  icon,
  title,
  figure,
  sub,
  delta,
  chart,
}: {
  id: TileId;
  open: boolean;
  onPress: () => void;
  icon: IconName;
  title: string;
  figure: ReactNode;
  sub: string;
  delta?: number | null;
  chart: ReactNode;
}) {
  return (
    <Pressable
      testID={`today-${id}`}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={({ pressed }) => ({ flex: 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}
    >
      <Card
        style={{
          flex: 1,
          gap: 4,
          paddingHorizontal: 12,
          paddingVertical: 12,
          borderWidth: 1.5,
          borderColor: open ? C.main : C.line,
        }}
      >
        <Row gap={6}>
          <View
            style={{
              width: 26,
              height: 26,
              borderRadius: 8,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: C.mainSoft,
            }}
          >
            <Icon name={icon} size={16} color={C.main} />
          </View>
          <Txt
            size={13}
            w={600}
            color={C.muted}
            style={{ flex: 1, lineHeight: 16 }}
            numberOfLines={2}
            maxFontSizeMultiplier={1.2}
          >
            {title}
          </Txt>
          <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
            <Icon name="down" size={14} color={C.muted} />
          </View>
        </Row>
        <Txt
          size={24}
          w={800}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          maxFontSizeMultiplier={1.1}
          style={{ flexGrow: 1, textAlignVertical: 'bottom' }}
        >
          {figure}
        </Txt>
        <Row between gap={6} style={{ alignItems: 'flex-end', minHeight: 44 }}>
          <View style={{ flex: 1 }}>
            <Muted size={11} style={{ lineHeight: 15 }} maxFontSizeMultiplier={1.2}>
              {sub}
              {delta !== null && delta !== undefined ? (
                <Txt size={11} w={700} color={delta >= 0 ? C.ok : C.red}>
                  {` ${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}%`}
                </Txt>
              ) : null}
            </Muted>
          </View>
          {chart}
        </Row>
      </Card>
    </Pressable>
  );
}

function Panel({ id, children }: { id: TileId; children: ReactNode }) {
  const move = useMoves();
  return (
    <Animated.View style={move.settle(0, 350)}>
      <Card testID={`today-${id}-panel`}>{children}</Card>
    </Animated.View>
  );
}

/** Rows as wide as the card's own text. */
const Rows = ({ children }: { children: ReactNode }) => (
  <View style={{ marginHorizontal: -14 }}>{children}</View>
);

const Big = ({ text, note }: { text: string; note: string }) => (
  <View>
    <Txt size={24} w={800}>
      {text}
    </Txt>
    <Muted>{note}</Muted>
  </View>
);

function Num({ value, money }: { value: number; money?: boolean }) {
  const n = useCountUp(value);
  return <>{money ? short(n) : grouped(n)}</>;
}

/** A ring drawn to the share done. */
function Ring({ share }: { share: number }) {
  const shown = useCountUp(Math.round(share * 1000)) / 1000;
  const r = 18.5;
  const c = 2 * Math.PI * r;
  return (
    <Svg width={44} height={44} aria-hidden>
      <Circle cx={22} cy={22} r={r} fill="none" stroke={C.greySoft} strokeWidth={5} />
      {shown ? (
        <Circle
          cx={22}
          cy={22}
          r={r}
          fill="none"
          stroke={C.main}
          strokeWidth={5}
          strokeLinecap="round"
          strokeDasharray={`${c * shown} ${c}`}
          transform="rotate(-90 22 22)"
        />
      ) : null}
    </Svg>
  );
}

/** One bar split into its parts; the names are in the open tile. */
function Split({ parts }: { parts: { label: string; n: number; tone: keyof typeof DOT }[] }) {
  return (
    <View
      style={{
        width: 48,
        height: 10,
        marginBottom: 4,
        borderRadius: 99,
        overflow: 'hidden',
        flexDirection: 'row',
        gap: 2,
        backgroundColor: C.greySoft,
      }}
    >
      {parts.map((p) =>
        p.n ? (
          <View key={p.label} style={{ flex: p.n, minWidth: 3, backgroundColor: DOT[p.tone] }} />
        ) : null,
      )}
    </View>
  );
}
