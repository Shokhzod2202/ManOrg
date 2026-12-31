import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  C,
  ErrorNote,
  good,
  H2,
  Icon,
  List,
  ListRow,
  Loaded,
  Muted,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { weekdayName } from '../../lib/shift-text';
import { sameTimes, WEEK, type WeekPlan as Plan } from '../../shared';
import { Chips } from '../chips';
import { TimeField } from '../time-field';

/** Each person's usual week; a tap changes it. */
export function WeekPlan() {
  const plans = useLoad<{ items: Plan[] }>('/shifts');
  const [open, setOpen] = useState<Plan | null>(null);
  return (
    <>
      <Loaded
        state={plans}
        isEmpty={(d) => !d.items.length}
        empty={t('Nobody works shifts here yet. Add people under People.')}
      >
        {(d) => (
          <List testID="week-plan">
            {d.items.map((p, i) => (
              <ListRow
                key={p.employee.id}
                first={i === 0}
                testID="plan-person"
                onPress={() => setOpen(p)}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt w={700}>{p.employee.name}</Txt>
                  <Muted>
                    {p.days.length
                      ? sameTimes(p.days)
                          .map((g) => `${g.days.map(weekdayName).join(', ')} · ${g.times}`)
                          .join('\n')
                      : t('No shifts planned')}
                  </Muted>
                </View>
                <Icon name="right" size={18} color={C.muted} />
              </ListRow>
            ))}
          </List>
        )}
      </Loaded>
      <Sheet open={open !== null} onClose={() => setOpen(null)} testID="week-editor">
        {open ? (
          <WeekEditor
            key={open.employee.id}
            plan={open}
            onDone={() => {
              setOpen(null);
              void plans.reload();
            }}
          />
        ) : null}
      </Sheet>
    </>
  );
}

type Times = { startTime: string; endTime: string };

function WeekEditor({ plan, onDone }: { plan: Plan; onDone: () => void }) {
  const [days, setDays] = useState<Record<number, Times>>(
    Object.fromEntries(
      plan.days.map((d) => [d.weekday, { startTime: d.startTime, endTime: d.endTime }]),
    ),
  );
  const act = useAction();
  const on = WEEK.filter((w) => days[w]);
  const whole = on.every(
    (w) => days[w]!.startTime && days[w]!.endTime && days[w]!.startTime !== days[w]!.endTime,
  );
  const toggle = (w: number) => {
    const next = { ...days };
    // A new day starts on the times of another day of theirs, in plain sight.
    if (next[w]) delete next[w];
    else next[w] = { ...(days[on[0] ?? -1] ?? { startTime: '09:00', endTime: '18:00' }) };
    setDays(next);
  };
  const save = async () => {
    const ok = await act.run(async () => {
      await api.put('/shifts', {
        employeeId: plan.employee.id,
        days: on.map((w) => ({ weekday: w, ...days[w]! })),
      });
      return true;
    });
    if (!ok) return;
    good();
    onDone();
  };
  return (
    <>
      <H2>{plan.employee.name}</H2>
      <Muted>{t('Tap the days they work.')}</Muted>
      <Chips
        items={WEEK.map((w) => ({ id: String(w), label: weekdayName(w), testID: `day-${w}` }))}
        on={on.map(String)}
        onPress={(id) => toggle(Number(id))}
      />
      {on.map((w) => (
        <View key={w} style={{ gap: 6 }}>
          <Row gap={10} style={{ alignItems: 'flex-start' }}>
            <TimeField
              label={t('{day} start', { day: weekdayName(w) })}
              value={days[w]!.startTime}
              onChange={(startTime) => setDays({ ...days, [w]: { ...days[w]!, startTime } })}
              testID={`start-${w}`}
            />
            <TimeField
              label={t('{day} end', { day: weekdayName(w) })}
              value={days[w]!.endTime}
              onChange={(endTime) => setDays({ ...days, [w]: { ...days[w]!, endTime } })}
              testID={`end-${w}`}
            />
          </Row>
        </View>
      ))}
      <ErrorNote error={act.error} />
      <Btn
        label={t('Save week')}
        busy={act.busy}
        disabled={!whole}
        onPress={() => void save()}
        testID="week-save"
      />
    </>
  );
}
