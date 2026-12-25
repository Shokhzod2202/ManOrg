'use client';
import { useState } from 'react';
import { Icon } from '../../../components/icons';
import { PunchCard } from '../../../components/punch-card';
import {
  AskCorrection,
  CorrectionsWaiting,
  PunchEditor,
} from '../../../components/punch-corrections';
import { ShiftCalendar } from '../../../components/shift-calendar';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, put } from '../../../lib/api';
import { seoulDate } from '../../../lib/format';
import { isManager, useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';
import { count, weekday } from '../../../lib/format';
import { intl, t } from '../../../lib/i18n';

/**
 * Shifts and work hours (store plan, approved 2026-12-06): the Bakery app's shifts in the store
 * app. Employees punch in and out (server time only, CLAUDE.md rule 3); admins see who is in
 * now, plan each person's week and read the month's hours.
 */

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

interface Person {
  id: string;
  name: string;
}
interface PlanDay {
  weekday: number;
  startTime: string;
  endTime: string;
}
interface Plans {
  items: { employee: Person; days: PlanDay[] }[];
}
interface Dashboard {
  employees: {
    employee: Person;
    days: {
      date: string;
      sessions: { startedAt: string; endedAt: string | null; status: string }[];
    }[];
  }[];
}
interface Hours {
  month: string;
  people: { employee: Person; minutes: number; daysWorked: number; unfinished: number }[];
  totals: { minutes: number };
}

const hm = (iso: string) =>
  new Date(iso).toLocaleTimeString(intl(), {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
  });
const hours = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;

/** One person's week: a start and end time for each working day. */
function WeekEditor({ row, onDone }: { row: Plans['items'][number]; onDone: () => void }) {
  const [days, setDays] = useState<Record<number, { startTime: string; endTime: string }>>(
    Object.fromEntries(
      row.days.map((d) => [d.weekday, { startTime: d.startTime, endTime: d.endTime }]),
    ),
  );
  const act = useAction();
  return (
    <div className="stack" style={{ padding: '4px 0 14px' }} data-testid="week-editor">
      {WEEKDAYS.map((w, i) => {
        const d = days[i];
        return (
          <div key={w} className="row">
            <button
              type="button"
              className={`chip-btn${d ? ' on' : ''}`}
              aria-pressed={!!d}
              style={{ width: 64 }}
              onClick={() => {
                const next = { ...days };
                if (d) delete next[i];
                else next[i] = { startTime: '09:00', endTime: '18:00' };
                setDays(next);
              }}
            >
              {weekday(w)}
            </button>
            {d ? (
              <>
                <input
                  type="time"
                  aria-label={t('{day} start', { day: weekday(w) })}
                  value={d.startTime}
                  onChange={(e) => setDays({ ...days, [i]: { ...d, startTime: e.target.value } })}
                />
                <span>{t('to')}</span>
                <input
                  type="time"
                  aria-label={t('{day} end', { day: weekday(w) })}
                  value={d.endTime}
                  onChange={(e) => setDays({ ...days, [i]: { ...d, endTime: e.target.value } })}
                />
              </>
            ) : (
              <span className="muted small">{t('Day off')}</span>
            )}
          </div>
        );
      })}
      <ErrorNote error={act.error} />
      <button
        disabled={act.busy}
        onClick={async () => {
          const r = await act.run(() =>
            put('/shifts', {
              employeeId: row.employee.id,
              days: Object.entries(days).map(([w, d]) => ({ weekday: Number(w), ...d })),
            }),
          );
          if (r !== undefined) onDone();
        }}
      >
        {t('Save week')}
      </button>
    </div>
  );
}

function Plan() {
  const plans = useLoad(() => get<Plans>('/shifts'));
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Loaded
      state={plans}
      isEmpty={(d) => !d.items.length}
      empty={t('Nobody works shifts here yet. Add people under People.')}
    >
      {(d) => (
        <div className="card list">
          {d.items.map((r) => (
            <div key={r.employee.id}>
              <button
                type="button"
                className="list-row as-button"
                aria-expanded={open === r.employee.id}
                onClick={() => setOpen(open === r.employee.id ? null : r.employee.id)}
              >
                <span className="ico">
                  <Icon name="users" />
                </span>
                <span className="grow">
                  <b>{r.employee.name}</b>
                  <span className="muted small">
                    {r.days.length
                      ? r.days
                          .map((x) => `${weekday(x.weekday)} ${x.startTime}–${x.endTime}`)
                          .join(', ')
                      : t('No shifts planned')}
                  </span>
                </span>
              </button>
              {open === r.employee.id ? (
                <WeekEditor
                  row={r}
                  onDone={() => {
                    setOpen(null);
                    void plans.reload();
                  }}
                />
              ) : null}
            </div>
          ))}
        </div>
      )}
    </Loaded>
  );
}

function NowIn() {
  const today = seoulDate();
  const dash = useLoad(() => get<Dashboard>(`/dashboard/shifts?from=${seoulDate(-1)}&to=${today}`));
  return (
    <Loaded state={dash}>
      {(d) => {
        const rows = d.employees.map((e) => {
          const s = e.days.flatMap((x) => x.sessions).find((x) => x.status !== 'ended');
          return { who: e.employee, s };
        });
        const inNow = rows.filter((r) => r.s);
        return (
          <section className="card stack" data-testid="now-in">
            <div className="row between">
              <b>{t('Now in the store')}</b>
              <span className="pill ok">{t('{n} in', { n: inNow.length })}</span>
            </div>
            <span className="small">
              {inNow.length
                ? inNow
                    .map((r) =>
                      r.s!.status === 'paused'
                        ? t('{name} ({time}, on a break)', {
                            name: r.who.name,
                            time: hm(r.s!.startedAt),
                          })
                        : `${r.who.name} (${hm(r.s!.startedAt)})`,
                    )
                    .join(', ')
                : t('Nobody has started a shift.')}
            </span>
          </section>
        );
      }}
    </Loaded>
  );
}

function MonthHours() {
  const data = useLoad(() => get<Hours>('/work-hours'));
  return (
    <Loaded state={data} isEmpty={(d) => !d.people.length} empty={t('No hours this month yet.')}>
      {(d) => (
        <div className="card list" data-testid="hours">
          <div className="list-row">
            <span className="grow">
              <b>{d.month}</b>
              <span className="muted small">{t('Finished shifts, by server time')}</span>
            </span>
            <b>{hours(d.totals.minutes)}</b>
          </div>
          {d.people.map((p) => (
            <div key={p.employee.id} className="list-row">
              <span className="grow">
                <b>{p.employee.name}</b>
                <span className="muted small">
                  {count(p.daysWorked, 'day')}
                  {p.unfinished
                    ? ' ' + t('· {unfinished} shift not ended', { unfinished: p.unfinished })
                    : ''}
                </span>
              </span>
              <b>{hours(p.minutes)}</b>
            </div>
          ))}
        </div>
      )}
    </Loaded>
  );
}

type View = 'calendar' | 'week' | 'hours';

/**
 * Decided 2026-12-26 (owner): the shift pages work as in the Bakery app. Everyone has the calendar;
 * admins decide corrections and edit punches; Managers and staff have their punch card and ask
 * for corrections; admins and Managers plan the week.
 */
export default function Shifts() {
  const { org } = useSession();
  const admin = org?.role === 'admin';
  const manager = isManager(org);
  const plans = admin || manager;
  const [view, setView] = useState<View>('calendar');
  const [pick, setPick] = useState<{ id: string; date: string } | null>(null);
  // Goes up after a correction, so the calendar and the hours are read again.
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((v) => v + 1);
  const views: [View, string][] = [
    ['calendar', t('Calendar')],
    ...(plans ? [['week', t('Week plan')] as [View, string]] : []),
    ['hours', admin ? t('Hours') : t('My hours')],
  ];
  return (
    <div className="stack">
      <PageHead title={plans ? t('Shifts and hours') : t('My shift')} />
      {admin ? null : <PunchCard title={plans ? t('My shift') : t('Punch card')} />}
      {plans ? <NowIn /> : null}
      {admin ? <CorrectionsWaiting onDecided={changed} /> : null}
      <div className="seg" role="tablist">
        {views.map(([v, label]) => (
          <button
            key={v}
            role="tab"
            type="button"
            aria-selected={view === v}
            className={view === v ? 'on' : ''}
            data-testid={`shifts-${v}`}
            onClick={() => setView(v)}
          >
            {label}
          </button>
        ))}
      </div>
      {view === 'calendar' ? (
        <>
          <ShiftCalendar
            everyone={plans}
            version={version}
            onPick={admin ? (who, date) => setPick({ id: who.id, date }) : undefined}
          />
          {admin ? <Editor pick={pick} onChange={changed} /> : <AskCorrection />}
        </>
      ) : view === 'week' ? (
        <Plan />
      ) : (
        <MonthHours key={version} />
      )}
    </div>
  );
}

/** The punch editor with everyone who works shifts to choose from. */
function Editor({
  pick,
  onChange,
}: {
  pick: { id: string; date: string } | null;
  onChange: () => void;
}) {
  const plans = useLoad(() => get<Plans>('/shifts'));
  return (
    <PunchEditor
      people={plans.data?.items.map((p) => p.employee) ?? []}
      pick={pick}
      onChange={onChange}
    />
  );
}
