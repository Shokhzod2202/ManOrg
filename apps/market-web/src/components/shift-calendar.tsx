'use client';
import { useEffect, useRef, useState } from 'react';
import { get, patch } from '../lib/api';
import { seoulDate } from '../lib/format';
import { useHabit } from '../lib/habits';
import { mark, t } from '../lib/i18n';
import { useSession } from '../lib/session';
import {
  addDays,
  dayLabel,
  flagText,
  hm,
  hoursText,
  monthLabel,
  moveBy,
  type PunchEvent,
  rangeOf,
  type ShiftDay,
  type Span,
  SPANS,
} from '../lib/shift-days';
import { useLoad } from '../lib/use-load';
import { Loaded } from './ui';

/**
 * Decided 2026-12-26 (owner): stores see shifts as the Bakery app does (SHF-2, SHF-6 to SHF-8): a
 * calendar by day, week or month, one colour per person, red where punches differ from the plan.
 */
interface Dashboard {
  employees: {
    employee: { id: string; name: string };
    removedOn: string | null;
    color: number;
    days: ShiftDay[];
  }[];
}

/** People's colours; never red, which is kept for differences. */
const COLORS = [
  '#e3ecfb',
  '#e5f4ea',
  '#fdf0d9',
  '#efe6fa',
  '#dff3f5',
  '#fbe7f0',
  '#eceff3',
  '#f3f0dc',
];
/** Pale on light looks, a dark tint at night (--person-tint). */
const tint = (i: number) =>
  `color-mix(in srgb, ${COLORS[i % COLORS.length]} var(--person-tint), var(--card))`;
const SPAN_LABEL = { day: mark('Day'), week: mark('Week'), month: mark('Month') } as const;

/** Each pause and return of one shift, in order; the start and end are in the time range. */
function Steps({ events }: { events: PunchEvent[] }) {
  const steps: string[] = [];
  let paused = false;
  for (const e of events) {
    const away = e.outsideBakery ? ` (${t('away')})` : '';
    if (e.eventType === 'pause') {
      steps.push(t('paused {time}', { time: hm(e.occurredAt) }) + away);
      paused = true;
    } else if (e.eventType === 'start' && paused) {
      steps.push(t('back {time}', { time: hm(e.occurredAt) }) + away);
      paused = false;
    } else if (e.eventType === 'end' && away)
      steps.push(t('ended {time}', { time: hm(e.occurredAt) }) + away);
  }
  return steps.length ? <span className="muted">{steps.join(' · ')}</span> : null;
}

function DayCell({
  day,
  date,
  name,
  color,
  compact,
  showPlan,
  onPick,
}: {
  day: ShiftDay | undefined;
  date: string;
  name: string;
  color: string;
  compact: boolean;
  showPlan: boolean;
  onPick?: () => void;
}) {
  // Marks compare with the plan, so hiding the plan hides them, except "away from the workplace".
  const flags = (day?.flags ?? []).filter((f) => showPlan || f.code === 'OUTSIDE_BAKERY');
  const label = t('{name}, {date}', { name, date: dayLabel(date) });
  if (!day || ((!showPlan || !day.planned) && !day.sessions.length))
    return (
      <div>
        {onPick ? (
          <button
            type="button"
            className="cal-empty"
            aria-label={t('Add a punch for {name} on {date}', { name, date: dayLabel(date) })}
            onClick={onPick}
          >
            +
          </button>
        ) : null}
      </div>
    );
  const inside = compact ? (
    <>
      <b>{day.workedMinutes ? Math.round(day.workedMinutes / 6) / 10 : '—'}</b>
      {flags.length ? <span className="cal-flag">!</span> : null}
    </>
  ) : (
    <>
      {showPlan && day.planned ? (
        <span className="muted">
          {/* "09:00–18:00" never breaks in the middle, in any language. */}
          {t('Plan {start}–{end}', { start: day.planned.startTime, end: day.planned.endTime })
            .split(/(\d\d:\d\d–\d\d:\d\d)/)
            .map((part, i) =>
              i % 2 ? (
                <span key={part} className="nowrap">
                  {part}
                </span>
              ) : (
                part
              ),
            )}
          {day.planned.endDate !== day.planned.startDate ? ` (${t('ends next day')})` : ''}
        </span>
      ) : null}
      {day.sessions.map((s) => (
        <span key={s.startedAt} className="cal-session">
          <b>
            {hm(s.startedAt)}–{s.endedAt ? hm(s.endedAt) : s.status === 'ended' ? '?' : t('now')}
          </b>
          <Steps events={s.events} />
        </span>
      ))}
      {day.workedMinutes ? (
        <span>{t('{time} worked', { time: hoursText(day.workedMinutes) })}</span>
      ) : null}
      {flags.map((f) => (
        <span key={`${f.code}-${f.action ?? ''}`} className="cal-flag">
          {flagText(f)}
        </span>
      ))}
    </>
  );
  const props = {
    className: `cal-block${flags.length ? ' red' : ''}${compact ? ' small' : ''}`,
    style: { background: color },
    title: compact ? flags.map(flagText).join(' ') || undefined : undefined,
  };
  return (
    <div>
      {onPick ? (
        <button type="button" {...props} aria-label={compact ? label : undefined} onClick={onPick}>
          {inside}
        </button>
      ) : (
        <div {...props}>{inside}</div>
      )}
    </div>
  );
}

export function ShiftCalendar({
  everyone,
  version = 0,
  onPick,
}: {
  /** Reads the whole team; otherwise the server gives what Employee access allows. */
  everyone: boolean;
  /** Changes when a punch was corrected, to read the calendar again. */
  version?: number;
  onPick?: (who: { id: string; name: string }, date: string) => void;
}) {
  const { me, reloadMe } = useSession();
  // A phone opens on one day, a wider screen on the week; then on the view the person usually picks.
  const [phone] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches,
  );
  const [span, setSpan, learned] = useHabit<Span>('shifts.span', phone ? 'day' : 'week', SPANS);
  const [anchor, setAnchor] = useState(() => seoulDate());
  const [showPlan, setShowPlan] = useState(me?.preferences?.showShiftPlan !== false);
  const { from, to } = rangeOf(span, anchor);
  const state = useLoad(
    () =>
      get<Dashboard>(
        `${everyone ? '/dashboard/shifts' : '/dashboard/me'}?from=${from}&to=${to}${everyone ? '' : '&all=true'}`,
      ),
    [everyone, from, to, version],
  );
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const today = seoulDate();
  const compact = span === 'month';
  // Week and month scroll sideways under the names, and open at today.
  const width = compact ? 46 : span === 'week' ? 112 : 0;
  const box = useRef<HTMLDivElement>(null);
  const ready = state.data !== null;
  useEffect(() => {
    const el = box.current;
    const cell = el?.querySelector<HTMLElement>('[data-today]');
    const name = el?.querySelector<HTMLElement>('.cal-name');
    if (!el || !cell || !name || el.scrollWidth <= el.clientWidth) return;
    // Whole days only, with today the last of them: what just happened is what people look for.
    const fit = Math.max(1, Math.floor((el.clientWidth - name.offsetWidth) / cell.offsetWidth));
    el.scrollLeft = Math.max(0, cell.offsetLeft - name.offsetWidth - (fit - 1) * cell.offsetWidth);
  }, [span, from, ready]);

  return (
    <section className="card stack" data-testid="shift-calendar">
      <div className="seg" role="tablist" aria-label={t('Calendar range')}>
        {SPANS.map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={span === v}
            className={span === v ? 'on' : ''}
            data-testid={`span-${v}`}
            onClick={() => setSpan(v)}
          >
            {t(SPAN_LABEL[v])}
          </button>
        ))}
      </div>
      <div className="row between cal-nav">
        <button
          type="button"
          className="ghost"
          aria-label={t('Previous')}
          onClick={() => setAnchor(moveBy(span, anchor, -1))}
        >
          ‹
        </button>
        <b data-testid="cal-range">
          {span === 'month'
            ? monthLabel(from)
            : from === to
              ? dayLabel(from)
              : `${dayLabel(from)} – ${dayLabel(to)}`}
        </b>
        <button
          type="button"
          className="ghost"
          aria-label={t('Next')}
          onClick={() => setAnchor(moveBy(span, anchor, 1))}
        >
          ›
        </button>
      </div>
      <div className="row between">
        <label className="check-row">
          <input
            type="checkbox"
            checked={showPlan}
            onChange={(e) => {
              const show = e.target.checked;
              setShowPlan(show);
              void patch('/me', { preferences: { showShiftPlan: show } }, { org: null })
                .then(() => reloadMe())
                .catch(() => setShowPlan(!show));
            }}
          />
          {t('Show planned shifts')}
        </label>
        {today < from || today > to ? (
          <button type="button" className="link" onClick={() => setAnchor(today)}>
            {t('Today')}
          </button>
        ) : null}
      </div>
      {learned ? (
        <span className="muted small">{t('Opened on the view you usually pick.')}</span>
      ) : null}
      <Loaded
        state={state}
        isEmpty={(d) => !d.employees.length}
        empty={t('No shifts to show yet.')}
      >
        {(d) => (
          <div className="cal-scroll" ref={box}>
            <div
              className="cal"
              style={{
                gridTemplateColumns: `var(--cal-name) repeat(${days.length}, minmax(${width}px, 1fr))`,
                // As wide as its days, so the names stay put to the last one.
                minWidth: width ? `calc(var(--cal-name) + ${days.length * width}px)` : undefined,
              }}
            >
              <div className="cal-head cal-name">{t('Name')}</div>
              {days.map((x) => (
                <div
                  key={x}
                  className={`cal-head${x === today ? ' now' : ''}`}
                  data-today={x === today ? '' : undefined}
                >
                  {compact ? Number(x.slice(8)) : dayLabel(x)}
                </div>
              ))}
              {d.employees.map((e) => {
                const byDate = new Map(e.days.map((x) => [x.date, x]));
                const name = e.removedOn
                  ? t('{name} (left)', { name: e.employee.name })
                  : e.employee.name;
                return [
                  <div key={e.employee.id} className="cal-name">
                    <b>{name}</b>
                  </div>,
                  ...days.map((x) => (
                    <DayCell
                      key={`${e.employee.id}-${x}`}
                      day={byDate.get(x)}
                      date={x}
                      name={name}
                      color={tint(e.color)}
                      compact={compact}
                      showPlan={showPlan}
                      // Someone who left keeps their history but gets no new punches; nobody
                      // punches in the future.
                      onPick={
                        onPick && !e.removedOn && x <= today
                          ? () => onPick(e.employee, x)
                          : undefined
                      }
                    />
                  )),
                ];
              })}
            </div>
          </div>
        )}
      </Loaded>
    </section>
  );
}
