import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import Animated from 'react-native-reanimated';
import {
  C,
  Card,
  Choice,
  grouped,
  H2,
  LinkBtn,
  Loaded,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useLoad,
  won,
} from '@manorg/app-native';
import { weekdayText } from '../../lib/date-words';
import { recentDay } from '../../lib/days';
import { useOpen } from '../../lib/open';
import {
  changePct,
  noSales,
  SALES_AGAINST,
  SALES_PERIODS,
  type SalesDay,
  type SalesPeriod,
  type SalesReport,
} from '../../shared';
import { MoneyBar, SalesBars } from './bars';
import { useCountUp, useMoves } from './motion';

/** What a store sold: today, in 7 days or this month, with the profit and the best sellers. */
export function SalesCard() {
  const open = useOpen();
  const [period, setPeriod] = useState<SalesPeriod>('today');
  const report = useLoad<SalesReport>(`/market/sales/report?period=${period}`);
  // The bars rise again when the app comes back after a while, not after a quick switch, which
  // would also close a day picked a moment ago.
  const [shown, setShown] = useState(0);
  const { reload } = report;
  useEffect(() => {
    let left = 0;
    const s = AppState.addEventListener('change', (now) => {
      if (now === 'background') left = Date.now();
      else if (now === 'active' && left && Date.now() - left > 30_000) {
        left = 0;
        setShown((n) => n + 1);
        void reload();
      }
    });
    return () => s.remove();
  }, [reload]);
  return (
    <Card testID="sales-card">
      <H2>{t('Sales')}</H2>
      <Choice
        label={t('Sales period')}
        options={SALES_PERIODS.map(([id, label]) => ({ id, label: t(label) }))}
        value={period}
        onChange={setPeriod}
      />
      <Loaded
        state={report}
        isEmpty={noSales}
        empty={t('No sales recorded yet. Record what sells with Sold on the Scan tab.')}
      >
        {(r) => <Report key={`${r.period}:${r.from}:${r.to}:${shown}`} r={r} />}
      </Loaded>
      <LinkBtn
        label={`${t('By hour, day, month or product')} →`}
        onPress={() => open('/app/reports')}
        testID="sales-all-reports"
      />
    </Card>
  );
}

function Report({ r }: { r: SalesReport }) {
  const open = useOpen();
  const total = useCountUp(r.total);
  const [picked, setPicked] = useState<string | null>(null);
  const prev = r.previous.total;
  const change = changePct(r.total, prev);
  const when = t(SALES_AGAINST[r.period]);
  const top = r.products[0]?.total || 1;
  return (
    <View style={{ gap: 14 }}>
      <Row between style={{ alignItems: 'flex-start' }}>
        <View accessible accessibilityLabel={won(r.total)}>
          <Txt size={30} w={800} testID="sales-total">
            {won(total)}
          </Txt>
          <Muted>{t('{n} sold', { n: grouped(r.units) })}</Muted>
        </View>
        {change !== null ? (
          <Pill
            kind={change >= 0 ? 'ok' : 'bad'}
            label={`${change >= 0 ? '▲' : '▼'} ${Math.abs(change)}%`}
          />
        ) : null}
      </Row>
      <SalesBars
        r={r}
        picked={picked}
        onPick={setPicked}
        name={(d) => (r.period === 'month' ? String(Number(d.slice(8))) : weekdayText(d))}
      />
      {picked ? <DayDetail key={picked} date={picked} onClose={() => setPicked(null)} /> : null}
      {r.costedTotal > 0 ? (
        <MoneyBar
          label={t('Profit')}
          value={won(r.profit)}
          share={r.profit / r.costedTotal}
          tone={r.profit < 0 ? 'down' : 'up'}
          note={t('{pct}% of {sales} sold: {vat} VAT and {cost} paid to suppliers taken off.', {
            pct: Math.round((r.profit / r.costedTotal) * 100),
            sales: won(r.costedTotal),
            vat: won(r.vat),
            cost: won(r.cost),
          })}
        />
      ) : null}
      <MoneyBar
        label={t('Against {when}', { when })}
        value={won(prev)}
        share={prev > 0 ? r.total / prev : 0}
        tone={prev > 0 && r.total < prev ? 'down' : 'up'}
        note={
          prev === 0
            ? t('No sales {when} to compare with.', { when })
            : r.total >= prev
              ? t('{amount} more than {when}.', { amount: won(r.total - prev), when })
              : t('{amount} to go to match {when}.', { amount: won(prev - r.total), when })
        }
      />
      {r.products.length ? (
        <>
          <Txt w={700}>{t('Best sellers')}</Txt>
          <Sellers
            rows={r.products.map((p) => ({ ...p, key: p.productId }))}
            total={r.total}
            top={top}
          />
        </>
      ) : null}
      {r.uncostedUnits > 0 ? (
        <Muted>
          {t(
            '{n} sold items have no bought price, so they are not in the profit. Take deliveries into stock from Invoices to keep what you paid.',
            { n: r.uncostedUnits },
          )}
        </Muted>
      ) : null}
      {r.unpricedUnits > 0 ? (
        <View>
          <Muted>
            {t('{n} sold items have no price, so they are not in the money.', {
              n: r.unpricedUnits,
            })}
          </Muted>
          <LinkBtn label={t('Set prices')} onPress={() => open('/app/products')} />
        </View>
      ) : null}
    </View>
  );
}

/** Products with their share of the sales and their profit. */
function Sellers({
  rows,
  total,
  top,
}: {
  rows: { key: string; name: string; units: number; total: number; profit: number }[];
  total: number;
  top: number;
}) {
  return rows.map((p, i) => (
    <MoneyBar
      key={p.key}
      label={`${p.name} · ${grouped(p.units)}`}
      value={won(p.total)}
      share={p.total / top}
      delay={200 + i * 120}
      note={
        total > 0 && p.total > 0
          ? [
              t('{pct}% of sales', { pct: Math.round((p.total / total) * 100) }),
              p.profit ? t('profit {amount}', { amount: won(p.profit) }) : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : undefined
      }
    />
  ));
}

/** One picked day: its total, items sold and best sellers, and the full report for that day. */
function DayDetail({ date, onClose }: { date: string; onClose: () => void }) {
  const open = useOpen();
  const move = useMoves();
  const day = useLoad<SalesDay>(`/market/sales/breakdown?by=product&from=${date}&to=${date}`);
  return (
    <Animated.View
      testID="sales-day"
      style={[
        {
          gap: 12,
          padding: 14,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: C.line,
          backgroundColor: C.paper,
        },
        move.settle(0, 280),
      ]}
    >
      <Row between>
        <Txt w={700}>{`${weekdayText(date)} · ${recentDay(date)}`}</Txt>
        <LinkBtn label={t('Hide')} onPress={onClose} testID="sales-day-close" />
      </Row>
      <Loaded state={day}>
        {(d) => (
          <>
            <Row between>
              <Txt size={20} w={800}>
                {won(d.total)}
              </Txt>
              <Muted>{t('{n} sold', { n: grouped(d.units) })}</Muted>
            </Row>
            {d.rows.length ? (
              <Sellers
                rows={d.rows.slice(0, 5).map((x) => ({ ...x, name: x.label }))}
                total={d.total}
                top={d.rows[0]?.total || 1}
              />
            ) : (
              <Muted>{t('Nothing sold on this day.')}</Muted>
            )}
          </>
        )}
      </Loaded>
      <LinkBtn
        label={t('This day by hour and product →')}
        onPress={() => open(`/app/reports?by=hour&from=${date}&to=${date}`)}
        testID="sales-day-report"
      />
    </Animated.View>
  );
}
