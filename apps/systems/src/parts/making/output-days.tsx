import { useState } from 'react';
import { View } from 'react-native';
import {
  Btn,
  C,
  Card,
  Empty,
  Field,
  H2,
  Loaded,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useLoad,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { dayText, seoulDate } from '../../lib/days';
import { hoursText, monthName } from '../../lib/shift-text';
import {
  oneDecimal,
  outputMonth,
  outputRange,
  pace,
  paceText,
  perHour,
  shiftMonth,
} from '../../shared';
import { Stepper } from '../checkout/bits';

/** One person's output for a month, newest day first, with that day's hours and pace. */
export function OutputDays({
  employeeId,
  title,
  onTop,
  onEdit,
}: {
  employeeId: string;
  title: string;
  /** Asked to go back to the top, e.g. after opening the month before from the bottom. */
  onTop?: () => void;
  /** An admin opens a day to log or correct it. */
  onEdit?: (date: string) => void;
}) {
  const now = seoulDate().slice(0, 7);
  const [month, setMonth] = useState(now);
  const [search, setSearch] = useState('');
  const { from, to } = outputRange(month);
  const out = useLoad<Schemas['OutputHistory']>(
    `/output?employee_id=${employeeId}&from=${from}&to=${to}`,
  );
  const hours = useLoad<Schemas['WorkHoursMonth']>(
    `/work-hours?month=${month}&employee_id=${employeeId}`,
  );
  return (
    <>
      <Stepper
        text={monthName(month)}
        onBack={() => setMonth(shiftMonth(month, -1))}
        onNext={month < now ? () => setMonth(shiftMonth(month, 1)) : undefined}
      />
      {onEdit ? (
        <Btn label={t('Log output')} onPress={() => onEdit(seoulDate())} testID="log-output-for" />
      ) : null}
      <Loaded state={out}>
        {(d) => {
          const m = outputMonth(d.days, hours.data?.people[0]?.days ?? [], search);
          return (
            <>
              <Card testID="output-month">
                <H2>{title}</H2>
                <Stats
                  items={[
                    [t('Days with output'), String(m.days.length)],
                    [t('Items'), String(m.total.items)],
                    [t('Worked'), hoursText(m.total.worked)],
                    [t('Expected'), hoursText(m.total.expected)],
                    [t('Pace'), paceText(m.pace)],
                    [t('Items per hour'), m.perHour],
                    [t('Cleaning'), t('{n} min', { n: m.total.cleaning })],
                  ]}
                />
                <Muted>
                  {t(
                    'Pace is the expected time for what was made ÷ the time worked (cleaning left out); 100% is on pace.',
                  )}
                </Muted>
                {m.untimed ? (
                  <Muted color={C.red}>
                    {m.untimed === 1
                      ? t('1 day with output has no finished shift and is left out of pace.')
                      : t('{n} days with output have no finished shift and are left out of pace.', {
                          n: m.untimed,
                        })}
                  </Muted>
                ) : null}
              </Card>
              {m.days.length ? (
                <Field
                  label={t('Search products')}
                  value={search}
                  onChangeText={setSearch}
                  autoCorrect={false}
                  testID="output-search"
                />
              ) : null}
              {m.query ? (
                <Muted testID="search-found">
                  {t('{n} pieces on {d} days', { n: m.found, d: m.shown.length })}
                </Muted>
              ) : null}
              {m.shown.length ? null : (
                <Card>
                  <Empty>{m.query ? t('No product matches.') : t('No output this month.')}</Empty>
                </Card>
              )}
              {m.shown.map((x) => (
                <DayCard key={x.date} d={x} onEdit={onEdit} />
              ))}
            </>
          );
        }}
      </Loaded>
      <Btn
        kind="ghost"
        icon="back"
        label={monthName(shiftMonth(month, -1))}
        onPress={() => {
          setMonth(shiftMonth(month, -1));
          onTop?.();
        }}
        testID="month-before"
      />
    </>
  );
}

function DayCard({
  d,
  onEdit,
}: {
  d: ReturnType<typeof outputMonth>['shown'][number];
  onEdit?: (date: string) => void;
}) {
  const p = pace(d.expectedMinutes, d.worked, d.cleaningMinutes);
  const lines = [
    ...d.personal.map((l) => ({
      key: `p${l.productId}`,
      name: l.name,
      n: l.quantity,
      team: null as string | null,
      by: l.enteredBy?.name,
    })),
    ...d.team.map((l) => ({
      key: `t${l.team.id}${l.productId}`,
      name: l.name,
      n: l.creditedQuantity,
      team: t('team {team}: {n} in all', { team: l.team.name, n: l.quantity }),
      by: l.enteredBy?.name,
    })),
  ];
  return (
    <Card testID="output-day">
      <Row between wrap>
        <Txt w={800} size={16}>
          {dayText(d.date)}
        </Txt>
        <Pill
          kind={p === null ? 'grey' : p >= 100 ? 'ok' : 'warn'}
          label={`${t('Pace')} ${paceText(p)}`}
        />
      </Row>
      <Stats
        items={[
          [t('Items'), String(oneDecimal(d.creditedQuantity))],
          [t('Worked'), hoursText(d.worked)],
          [t('Expected'), hoursText(Math.round(d.expectedMinutes))],
          [t('Items per hour'), perHour(d.creditedQuantity, d.worked)],
          [t('Cleaning'), t('{n} min', { n: d.cleaningMinutes })],
        ]}
      />
      {d.worked === 0 && lines.length ? (
        <Muted color={C.red}>
          {t('No finished shift this day: hours count once the shift is ended.')}
        </Muted>
      ) : null}
      {lines.length ? (
        lines.map((l) => (
          <Row
            key={l.key}
            between
            style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }}
          >
            <View style={{ flex: 1 }}>
              <Txt>{l.name}</Txt>
              {l.team || l.by ? (
                <Muted>
                  {[l.team, l.by ? t('by {name}', { name: l.by }) : null]
                    .filter(Boolean)
                    .join(' · ')}
                </Muted>
              ) : null}
            </View>
            <Txt w={800}>{l.n}</Txt>
          </Row>
        ))
      ) : (
        <Muted>{t('Nothing logged.')}</Muted>
      )}
      {onEdit ? (
        <Btn
          small
          kind="ghost"
          icon="edit"
          label={t('Edit')}
          onPress={() => onEdit(d.date)}
          testID="edit-output-day"
        />
      ) : null}
    </Card>
  );
}

/** Small named numbers, three in a row; four (hours, count, hours, minutes) on one. */
export const Stats = ({ items }: { items: [name: string, value: string][] }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 }}>
    {items.map(([name, value], i) => (
      <View
        key={name}
        style={{ width: items.length === 4 ? (i % 2 ? '21%' : '29%') : '33.33%', paddingRight: 6 }}
      >
        <Muted size={12} numberOfLines={2}>
          {name}
        </Muted>
        <Txt w={800} size={15} numberOfLines={1} adjustsFontSizeToFit>
          {value}
        </Txt>
      </View>
    ))}
  </View>
);
