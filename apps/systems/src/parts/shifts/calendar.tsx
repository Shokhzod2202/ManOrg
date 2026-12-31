import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance, Switch, View } from 'react-native';
import {
  api,
  C,
  Card,
  Choice,
  ErrorNote,
  Icon,
  LinkBtn,
  Loaded,
  Muted,
  R,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { seoulDate, seoulTime } from '../../lib/days';
import { useHabit } from '../../lib/habit';
import { useSession } from '../../lib/session';
import { hoursText, monthName, personColor } from '../../lib/shift-text';
import { dayLabel } from '../../lib/suppliers';
import {
  addDays,
  flagsShown,
  hasShift,
  mark,
  moveBy,
  rangeOf,
  type ShiftBoard,
  type ShiftDay,
  type Span,
  SPANS,
} from '../../shared';
import { Stepper } from '../checkout/bits';
import { DayTimes } from './day-times';

type Who = ShiftBoard['employees'][number];
const SPAN_LABEL = { day: mark('Day'), week: mark('Week'), month: mark('Month') } as const;
const nameOf = (e: Who) =>
  e.removedOn ? t('{name} (left)', { name: e.employee.name }) : e.employee.name;

/** Someone who left keeps their history but gets no new punches; nobody punches in the future. */
const mayEdit = (e: Who, date: string) => !e.removedOn && date <= seoulDate();

/** One day: a card per person, in words. An admin opens a person's punches from it. */
function DayList({
  people,
  date,
  showPlan,
  onPick,
}: {
  people: Who[];
  date: string;
  showPlan: boolean;
  onPick?: (who: Who['employee'], date: string) => void;
}) {
  return (
    <View style={{ gap: 8 }}>
      {people.map((e) => {
        const day = e.days.find((d) => d.date === date);
        const opens = onPick && mayEdit(e, date);
        return (
          <Pressable
            key={e.employee.id}
            testID="day-person"
            accessibilityRole={opens ? 'button' : undefined}
            accessibilityHint={opens ? t('Punch card editor') : undefined}
            disabled={!opens}
            onPress={() => onPick?.(e.employee, date)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              padding: 12,
              borderRadius: R.field,
              backgroundColor: personColor(e.color),
              borderWidth: 1.5,
              borderColor: flagsShown(day, showPlan).length ? C.red : 'transparent',
            }}
          >
            <View style={{ flex: 1, gap: 4 }}>
              <Txt w={800}>{nameOf(e)}</Txt>
              {hasShift(day, showPlan) ? (
                <DayTimes day={day} showPlan={showPlan} />
              ) : (
                <Muted>{t('No punches on this day.')}</Muted>
              )}
            </View>
            {opens ? <Icon name="right" size={18} color={C.muted} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const NAMES = 92;
const HEAD = 34;
const CELL = { week: { w: 92, h: 62 }, month: { w: 44, h: 46 } } as const;

/**
 * A week or a month: names stay on the left while the days slide. Every cell is the same size,
 * and a tap opens that day, where the words are.
 */
function Grid({
  people,
  days,
  span,
  showPlan,
  onDay,
}: {
  people: Who[];
  days: string[];
  span: 'week' | 'month';
  showPlan: boolean;
  onDay: (d: string) => void;
}) {
  const box = useRef<ScrollViewInstance>(null);
  const [wide, setWide] = useState(0);
  const today = seoulDate();
  const { w, h } = CELL[span];
  const at = days.indexOf(today);
  // Today is the last whole day shown: what just happened is what people look for.
  useEffect(() => {
    if (!wide || at < 0) return;
    const fit = Math.max(1, Math.floor(wide / w));
    box.current?.scrollTo({ x: Math.max(0, (at - fit + 1) * w), animated: false });
  }, [wide, at, w, days[0]]);
  return (
    <View style={{ flexDirection: 'row' }}>
      <View style={{ width: NAMES }}>
        <View style={{ height: HEAD, justifyContent: 'center' }}>
          <Muted>{t('Person')}</Muted>
        </View>
        {people.map((e) => (
          <View
            key={e.employee.id}
            style={{ height: h, justifyContent: 'center', paddingRight: 6 }}
          >
            <Txt size={13} w={700} numberOfLines={2} maxFontSizeMultiplier={1.2}>
              {nameOf(e)}
            </Txt>
          </View>
        ))}
      </View>
      <ScrollView
        ref={box}
        horizontal
        testID="shift-grid"
        style={{ flex: 1 }}
        onLayout={(e) => setWide(e.nativeEvent.layout.width)}
      >
        {days.map((d) => (
          <View key={d} style={{ width: w }}>
            <View style={{ height: HEAD, alignItems: 'center', justifyContent: 'center' }}>
              <Txt
                size={12}
                w={d === today ? 800 : 600}
                color={d === today ? C.main : C.muted}
                numberOfLines={1}
                maxFontSizeMultiplier={1.1}
              >
                {span === 'month' ? Number(d.slice(8)) : dayLabel(d)}
              </Txt>
            </View>
            {people.map((e) => (
              <Cell
                key={e.employee.id}
                day={e.days.find((x) => x.date === d)}
                label={t('{name}, {date}', { name: nameOf(e), date: dayLabel(d) })}
                color={personColor(e.color)}
                size={{ w, h }}
                times={span === 'week'}
                showPlan={showPlan}
                onPress={() => onDay(d)}
              />
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function Cell({
  day,
  label,
  color,
  size,
  times,
  showPlan,
  onPress,
}: {
  day: ShiftDay | undefined;
  label: string;
  color: string;
  size: { w: number; h: number };
  times: boolean;
  showPlan: boolean;
  onPress: () => void;
}) {
  const shown = hasShift(day, showPlan);
  const flags = flagsShown(day, showPlan).length > 0;
  const first = day?.sessions[0];
  const last = day?.sessions.at(-1);
  const line = !shown
    ? ''
    : first
      ? `${seoulTime(first.startedAt)}–${last?.endedAt ? seoulTime(last.endedAt) : ''}`
      : `${day.planned!.startTime}–${day.planned!.endTime}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ width: size.w, height: size.h, padding: 2 }}
    >
      {shown ? (
        <View
          style={{
            flex: 1,
            borderRadius: 8,
            backgroundColor: color,
            borderWidth: 1.5,
            borderColor: flags ? C.red : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {times ? (
            <Txt
              size={12}
              w={first ? 700 : 500}
              color={first ? C.ink : C.muted}
              numberOfLines={1}
              maxFontSizeMultiplier={1.1}
            >
              {line}
            </Txt>
          ) : null}
          <Txt
            size={12}
            w={times ? 500 : 700}
            color={flags ? C.red : times ? C.muted : C.ink}
            numberOfLines={1}
            maxFontSizeMultiplier={1.1}
          >
            {!day.workedMinutes
              ? first
                ? '—'
                : times
                  ? t('Plan')
                  : flags
                    ? '!'
                    : '·'
              : times
                ? hoursText(day.workedMinutes)
                : Math.round(day.workedMinutes / 6) / 10}
          </Txt>
        </View>
      ) : null}
    </Pressable>
  );
}

/** Who worked when: a day in words, or a week or month at a glance. */
export function ShiftCalendar({
  everyone,
  version,
  onPick,
}: {
  /** Reads the whole team; otherwise the server gives what this person may see. */
  everyone: boolean;
  /** Changes when a punch did, to read it again. */
  version: number;
  onPick?: (who: Who['employee'], date: string) => void;
}) {
  const { me, reloadMe } = useSession();
  const [span, setSpan, learned] = useHabit<Span>('shifts.span', 'day', SPANS);
  const [anchor, setAnchor] = useState(() => seoulDate());
  const saved = me?.preferences?.showShiftPlan !== false;
  const [showPlan, setShowPlan] = useState(saved);
  const act = useAction();
  const { from, to } = rangeOf(span, anchor);
  const board = useLoad<ShiftBoard>(
    `${everyone ? '/dashboard/shifts' : '/dashboard/me'}?from=${from}&to=${to}${everyone ? '' : '&all=true'}`,
  );
  const reload = board.reload;
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    void reload();
  }, [version, reload]);
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const today = seoulDate();
  const plan = (show: boolean) => {
    setShowPlan(show);
    void act
      .run(() => api.patch('/me', { preferences: { showShiftPlan: show } }, { org: null }))
      .then(() => reloadMe());
  };
  return (
    <Card testID="shift-calendar">
      <Choice
        label={t('Calendar range')}
        value={span}
        onChange={setSpan}
        options={SPANS.map((s) => ({ id: s, label: t(SPAN_LABEL[s]) }))}
      />
      <Stepper
        text={
          span === 'month'
            ? monthName(from)
            : from === to
              ? dayLabel(from)
              : `${dayLabel(from)} – ${dayLabel(to)}`
        }
        onBack={() => setAnchor(moveBy(span, anchor, -1))}
        onNext={() => setAnchor(moveBy(span, anchor, 1))}
      />
      {today < from || today > to ? (
        <View style={{ alignItems: 'center' }}>
          <LinkBtn label={t('Today')} onPress={() => setAnchor(today)} />
        </View>
      ) : null}
      <Row between>
        <Txt style={{ flex: 1 }}>{t('Show planned shifts')}</Txt>
        <Switch
          accessibilityLabel={t('Show planned shifts')}
          value={showPlan}
          onValueChange={plan}
          trackColor={{ true: C.main, false: C.fieldLine }}
        />
      </Row>
      <ErrorNote error={act.error} />
      {learned ? <Muted>{t('Opened on the view you usually pick.')}</Muted> : null}
      <Loaded
        state={board}
        isEmpty={(d) => !d.employees.length}
        empty={t('No shifts to show yet.')}
      >
        {(d) =>
          span === 'day' ? (
            <DayList people={d.employees} date={from} showPlan={showPlan} onPick={onPick} />
          ) : (
            <Grid
              people={d.employees}
              days={days}
              span={span}
              showPlan={showPlan}
              onDay={(day) => {
                setSpan('day');
                setAnchor(day);
              }}
            />
          )
        }
      </Loaded>
    </Card>
  );
}
