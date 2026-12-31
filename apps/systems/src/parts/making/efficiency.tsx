import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  Empty,
  good,
  H2,
  LinkBtn,
  Loaded,
  Muted,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  won,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { dayText, seoulDate } from '../../lib/days';
import { useOpen } from '../../lib/open';
import { useOrg } from '../../lib/session';
import { hoursText, monthName } from '../../lib/shift-text';
import { nightShiftDay, shiftMonth } from '../../shared';
import { Stepper } from '../checkout/bits';
import { Chips } from '../chips';
import { ConfirmSheet } from '../confirm-sheet';
import { Stats } from './output-days';

type Month = Schemas['Efficiency'];
type Line1 = Month['days'][number]['products'][number];

const minus = (n: number) => (n ? `−${won(n)}` : won(0));
const tone = (n: number) => (n < 0 ? C.red : C.ok);

/**
 * What one person's work brought in over a month: price minus ingredient cost, minus their labor
 * where the owner looks (the server leaves labor out for anyone else).
 */
export function Efficiency({ employeeId }: { employeeId: string }) {
  const [month, setMonth] = useState<string | null>(null);
  const [scope, setScope] = useState<'day' | 'month'>('day');
  const state = useLoad<Month>(
    `/output/efficiency?employee_id=${employeeId}${month ? `&month=${month}` : ''}`,
  );
  const shown = month ?? state.data?.month ?? seoulDate().slice(0, 7);
  const [moving, setMoving] = useState<{ from: string; to: string } | null>(null);
  const act = useAction();
  const move = () =>
    act.run(async () => {
      await api.post(`/output/${moving!.from}/move`, { employeeId, toDate: moving!.to });
      good();
      setMoving(null);
      void state.reload();
    });
  return (
    <>
      <Stepper
        text={monthName(shown)}
        onBack={() => setMonth(shiftMonth(shown, -1))}
        onNext={shown < seoulDate().slice(0, 7) ? () => setMonth(shiftMonth(shown, 1)) : undefined}
      />
      <Chips
        items={[
          { id: 'day', label: t('By day'), testID: 'scope-day' },
          { id: 'month', label: t('Month'), testID: 'scope-month' },
        ]}
        on={[scope]}
        onPress={(id) => setScope(id as 'day' | 'month')}
      />
      <Loaded state={state}>
        {(d) => (
          <>
            <Missing d={d} />
            {scope === 'month' ? (
              <WholeMonth d={d} />
            ) : (
              <>
                <Muted center>
                  {t('{month}: {amount} in all', {
                    month: monthName(d.month),
                    amount: won(d.totals.contribution),
                  })}
                  {d.labor ? '' : ` (${t('before labor cost')})`}
                </Muted>
                {d.days.length ? null : (
                  <Card>
                    <Empty>{t('No output this month.')}</Empty>
                  </Card>
                )}
                {[...d.days].reverse().map((x) => {
                  const to = nightShiftDay(x, d.days);
                  return (
                    <Card key={x.date} testID="eff-day">
                      <Row between>
                        <Txt w={800} size={16}>
                          {dayText(x.date)}
                        </Txt>
                        <Txt w={800} size={16} color={tone(x.contribution)}>
                          {won(x.contribution)}
                        </Txt>
                      </Row>
                      <Muted>
                        {[
                          hoursText(x.minutes),
                          t('{n} pieces', { n: x.quantity }),
                          x.perHour != null ? t('{amount}/h', { amount: won(x.perHour) }) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Muted>
                      {x.products.length ? (
                        x.products.map((p) => <Made key={p.productId} p={p} />)
                      ) : (
                        <Muted>{t('Hours without output logged.')}</Muted>
                      )}
                      <Costs d={x} labor={d.labor} />
                      {x.minutes === 0 && x.products.length ? (
                        <>
                          <Muted color={C.red}>
                            {to
                              ? t(
                                  'No shift started this day, but the shift that started on {date} has no output. It was probably logged the morning after.',
                                  { date: dayText(to) },
                                )
                              : t(
                                  'No finished shift this day: hours count once the shift is ended.',
                                )}
                          </Muted>
                          {to ? (
                            <Btn
                              small
                              label={t('Move output to {date}', { date: dayText(to) })}
                              onPress={() => setMoving({ from: x.date, to })}
                              testID="move-output"
                            />
                          ) : null}
                        </>
                      ) : null}
                    </Card>
                  );
                })}
              </>
            )}
            <ConfirmSheet
              open={moving !== null}
              title={t('Move output')}
              text={
                moving
                  ? t('Move {name}’s output of {from} to {to}, the day the shift started?', {
                      name: d.employee.name,
                      from: dayText(moving.from),
                      to: dayText(moving.to),
                    })
                  : ''
              }
              ok={t('Move output')}
              busy={act.busy}
              error={act.error}
              onConfirm={() => void move()}
              onCancel={() => setMoving(null)}
            />
          </>
        )}
      </Loaded>
    </>
  );
}

const Made = ({ p, more }: { p: Line1; more?: string }) => (
  <Row between style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }}>
    <View style={{ flex: 1 }}>
      <Txt>{p.name}</Txt>
      {more ? <Muted>{more}</Muted> : null}
    </View>
    <Txt w={800} style={{ width: 48, textAlign: 'right' }}>
      {p.quantity}
    </Txt>
    <Txt color={tone(p.contribution)} style={{ width: 92, textAlign: 'right' }}>
      {won(p.contribution)}
    </Txt>
  </Row>
);

/** What the total is made of. */
const Costs = ({
  d,
  labor,
}: {
  d: { revenue: number; ingredientCost: number; laborCost: number | null };
  labor: boolean;
}) => (
  <Stats
    items={[
      [t('Sales value'), won(d.revenue)],
      [t('Ingredients'), minus(d.ingredientCost)],
      ...(labor
        ? [[t('Labor'), d.laborCost == null ? '—' : minus(d.laborCost)] as [string, string]]
        : []),
    ]}
  />
);

function WholeMonth({ d }: { d: Month }) {
  return (
    <>
      <Card testID="eff-month">
        <Muted>
          {t('{name} brought in', { name: d.employee.name })}
          {d.labor ? '' : ` (${t('before labor cost')})`}
        </Muted>
        <Txt w={800} size={28} color={tone(d.totals.contribution)} testID="eff-total">
          {won(d.totals.contribution)}
        </Txt>
        <Muted>
          {d.totals.perHour != null
            ? t('{amount} per hour · {hours} worked', {
                amount: won(d.totals.perHour),
                hours: hoursText(d.minutes),
              })
            : t('No finished shifts this month.')}
        </Muted>
        <Costs d={d.totals} labor={d.labor} />
        {d.labor && d.hourlyRate != null ? (
          <Muted>{`${t('Labor')}: ${t('{amount}/h', { amount: won(d.hourlyRate) })}`}</Muted>
        ) : null}
      </Card>
      <Card testID="eff-products">
        <H2>{t('By product')}</H2>
        {d.products.length ? null : <Muted>{t('No output this month.')}</Muted>}
        {d.products.map((p) => (
          <Made
            key={p.productId}
            p={p}
            more={[
              `${t('Sales value')} ${won(p.revenue)}`,
              `${t('Ingredients')} ${minus(p.ingredientCost)}`,
              d.labor && p.laborCost != null ? `${t('Labor')} ${minus(p.laborCost)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        ))}
        {d.labor && d.totals.unassignedLabor ? (
          <Muted>
            {t('Hours on days without output cost {amount}; they are in the total.', {
              amount: won(d.totals.unassignedLabor),
            })}
          </Muted>
        ) : null}
      </Card>
    </>
  );
}

/** What is not in the figures yet, and where to fill it in. */
function Missing({ d }: { d: Month }) {
  const go = useOpen();
  const owner = useOrg().owner === true;
  const { missing } = d;
  if (d.labor && !missing.daysWithoutHours && !missing.prices && !missing.costs) return null;
  return (
    <Card testID="eff-missing">
      {d.labor ? null : owner ? (
        <LinkBtn
          color={C.red}
          label={t('Set {name}’s hourly cost in Work hours to include labor.', {
            name: d.employee.name,
          })}
          onPress={() => go('/app/hours')}
        />
      ) : (
        <Muted>{t('Labor cost is shown to owners only.')}</Muted>
      )}
      {missing.daysWithoutHours ? (
        <Muted color={C.red}>
          {missing.daysWithoutHours === 1
            ? t(
                '1 day has output but no finished shift, so its labor is not counted. End that shift in Shifts.',
              )
            : t(
                '{n} days have output but no finished shift, so their labor is not counted. End those shifts in Shifts.',
                { n: missing.daysWithoutHours },
              )}
        </Muted>
      ) : null}
      {missing.prices ? (
        <Muted color={C.red}>
          {missing.prices === 1
            ? t('1 product has no price and counts as ₩0.')
            : t('{n} products have no price and count as ₩0.', { n: missing.prices })}
        </Muted>
      ) : null}
      {missing.costs ? (
        <LinkBtn
          color={C.red}
          label={
            missing.costs === 1
              ? t('1 product has no ingredient cost yet (set it in Products).')
              : t('{n} products have no ingredient cost yet (set it in Products).', {
                  n: missing.costs,
                })
          }
          onPress={() => go('/app/products')}
        />
      ) : null}
    </Card>
  );
}
