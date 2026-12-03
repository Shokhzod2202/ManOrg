'use client';

import { useEffect, useRef, useState } from 'react';
import { Empty, ErrorBox, Flag, Loading, PageHead } from '../../../components/ui';
import {
  type ApiError,
  del,
  formatDate,
  formatMinutes,
  formatTime,
  patch,
  post,
  put,
  type Schemas,
  today,
} from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { useApi } from '../../../lib/use-api';
import { flagText, t } from '../../../lib/i18n';
import { Flash } from '../../../components/toaster';
import { confirmAction } from '../../../components/confirm';
import { toast } from '../../../lib/toast';
import { Select } from '../../../components/select';

type Dash = Schemas['ShiftDashboard'];
type Day = Schemas['TimesheetDay'];
type Plan = Schemas['ShiftPlan'];
type ChangeReq = Schemas['PunchChangeRequest'];

/** People colours (never red, which is kept for flags). */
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
/** Pale on light themes, a dark tint on the night theme (--person-tint in globals.css). */
const tint = (c: string) => `color-mix(in srgb, ${c} var(--person-tint), var(--card))`;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function mondayOf(iso: string) {
  const wd = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return addDays(iso, wd === 0 ? -6 : 1 - wd);
}

type Span = 'day' | 'week' | 'month';

function rangeOf(span: Span, anchor: string): { from: string; to: string } {
  if (span === 'day') return { from: anchor, to: anchor };
  if (span === 'week') {
    const from = mondayOf(anchor);
    return { from, to: addDays(from, 6) };
  }
  const from = `${anchor.slice(0, 7)}-01`;
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { from, to: addDays(next.toISOString().slice(0, 10), -1) };
}

function move(span: Span, anchor: string, step: number): string {
  if (span === 'day') return addDays(anchor, step);
  if (span === 'week') return addDays(anchor, 7 * step);
  const d = new Date(`${anchor.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + step);
  return d.toISOString().slice(0, 10);
}

/** SHF-2, SHF-6 to SHF-8: calendar by day, week or month, one colour per person, red for differences. */
export default function ShiftsPage() {
  const session = useSession();
  const { admin } = session;
  const [span, setSpan] = useState<Span>('week');
  const [anchor, setAnchor] = useState(today());
  const [isPhone, setIsPhone] = useState(false);
  const [pick, setPick] = useState<{ employeeId: string; date: string } | null>(null);
  useEffect(() => {
    const m = window.matchMedia('(max-width: 760px)');
    const on = () => setIsPhone(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  // On a phone the calendar opens on one day (decision 2026-11-14); week and month stay available.
  useEffect(() => {
    if (isPhone) setSpan('day');
  }, [isPhone]);
  const { from, to } = rangeOf(span, anchor);
  const { data, error, loading, reload } = useApi<Dash>(
    // Decided 2026-11-30: employees see everyone's shifts when Employee access allows it
    // ("All employees' shifts"); the server decides and answers with only theirs otherwise.
    `${admin ? '/dashboard/shifts' : '/dashboard/me'}?from=${from}&to=${to}${admin ? '' : '&all=true'}`,
    60_000,
  );
  const shown: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) shown.push(d);
  const now = today();
  const compact = span === 'month';
  // Decided 2026-11-28: planned shifts can be hidden, leaving the punches.
  const showPlan = session.me?.preferences?.showShiftPlan !== false;
  // Decided 2026-11-29: on a phone, week days get room to read and the calendar scrolls sideways
  // under the names, which stay put on the left; it opens scrolled to today.
  const dayCol = compact ? 52 : span === 'week' && isPhone ? 128 : 0;
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroller.current;
    const cell = box?.querySelector<HTMLElement>('[data-today]');
    const name = box?.querySelector<HTMLElement>('.cal-name');
    if (!box || !cell || !name || box.scrollWidth <= box.clientWidth) return;
    box.scrollLeft = Math.max(0, cell.offsetLeft - name.offsetWidth - cell.offsetWidth);
  }, [span, from, Boolean(data)]);

  return (
    <div className="page wide">
      <PageHead
        title={t('Shifts')}
        sub={from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`}
      >
        <div className="row wrap shift-bar">
          <div className="tabs" role="tablist" aria-label={t('Calendar range')}>
            {(['day', 'week', 'month'] as Span[]).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={span === v}
                className={span === v ? 'on' : ''}
                onClick={() => setSpan(v)}
              >
                {t(v[0]!.toUpperCase() + v.slice(1))}
              </button>
            ))}
          </div>
          <span className="row nowrap step-nav">
            <button
              className="btn ghost"
              onClick={() => setAnchor(move(span, anchor, -1))}
              aria-label={t('Previous')}
            >
              ‹
            </button>
            <button className="btn ghost" onClick={() => setAnchor(today())}>
              {t('Today')}
            </button>
            <button
              className="btn ghost"
              onClick={() => setAnchor(move(span, anchor, 1))}
              aria-label={t('Next')}
            >
              ›
            </button>
          </span>
          <label className="chip plan-toggle">
            <input
              type="checkbox"
              checked={showPlan}
              onChange={(e) => void session.setShowShiftPlan(e.target.checked)}
            />
            {t('Show planned shifts')}
          </label>
        </div>
      </PageHead>
      {admin ? <PunchRequests /> : null}
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error} onRetry={reload} />
      {data && !data.employees.length ? <Empty>{t('No employees yet.')}</Empty> : null}
      {data?.employees.length ? (
        <div className="scroll cal-scroll" ref={scroller}>
          <div
            className="cal"
            style={{
              gridTemplateColumns: `var(--cal-name) repeat(${shown.length}, ${dayCol ? `minmax(${dayCol}px, 1fr)` : 'minmax(0, 1fr)'})`,
              minWidth: dayCol ? 100 + shown.length * dayCol : undefined,
            }}
          >
            <div className="h cal-name">{t('Employee')}</div>
            {shown.map((d) => (
              <div
                key={d}
                className="h"
                data-today={d === now ? '' : undefined}
                style={d === now ? { color: 'var(--primary)' } : undefined}
              >
                {compact ? Number(d.slice(8)) : formatDate(d)}
                {!compact && d === now ? ' · Today' : ''}
              </div>
            ))}
            {data.employees.map((e) => (
              <Row
                key={e.employee.id}
                name={
                  e.removedOn
                    ? t('{name} (removed {date})', {
                        name: e.employee.name,
                        date: formatDate(e.removedOn),
                      })
                    : e.employee.name
                }
                color={tint(COLORS[e.color % COLORS.length] as string)}
                days={e.days}
                shown={shown}
                compact={compact}
                showPlan={showPlan}
                onPick={
                  // Someone removed keeps their history but gets no new punches.
                  admin && !e.removedOn
                    ? (date) => {
                        setPick({ employeeId: e.employee.id, date });
                        document
                          .getElementById('punch-editor')
                          ?.scrollIntoView({ behavior: 'smooth' });
                      }
                    : undefined
                }
              />
            ))}
          </div>
        </div>
      ) : null}
      {admin ? (
        <PunchEditor
          employees={
            data?.employees.map((e) =>
              e.removedOn
                ? { ...e.employee, name: t('{name} (removed)', { name: e.employee.name }) }
                : e.employee,
            ) ?? []
          }
          pick={pick}
          onChange={reload}
        />
      ) : null}
      {admin ? <PlanEditor /> : <MyChangeRequest />}
    </div>
  );
}

function Row({
  name,
  color,
  days,
  shown,
  compact,
  showPlan,
  onPick,
}: {
  name: string;
  color: string;
  days: Day[];
  shown: string[];
  compact: boolean;
  showPlan: boolean;
  onPick?: (date: string) => void;
}) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  return (
    <>
      <div className="cal-name">
        <b>{name}</b>
      </div>
      {shown.map((date) => {
        const d = byDate.get(date);
        // Every flag compares punches with the plan, so hiding the plan hides them too.
        // Flags compare with the plan, except "outside the bakery" (decided 2026-11-29).
        // Flags that do not compare with the plan show even with planned shifts hidden.
        const flags = (d?.flags ?? []).filter(
          (f) => showPlan || f.code === 'OUTSIDE_BAKERY' || f.code === 'NO_OUTPUT',
        );
        const flagged = Boolean(flags.length);
        if (!d || ((!showPlan || !d.planned) && !d.sessions.length))
          return (
            <div key={date}>
              {onPick ? (
                <button type="button" className="sr" onClick={() => onPick(date)}>
                  {t('Add a punch for {name} on {date}', { name, date })}
                </button>
              ) : null}
            </div>
          );
        if (compact)
          return (
            <div key={date} style={{ padding: 3 }}>
              <button
                type="button"
                className={flagged ? 'blk red' : 'blk'}
                style={{
                  background: color,
                  border: 'none',
                  width: '100%',
                  cursor: onPick ? 'pointer' : 'default',
                  font: 'inherit',
                }}
                onClick={onPick ? () => onPick(date) : undefined}
                title={flags.map((f) => f.message).join(' ')}
              >
                <b>{d.workedMinutes ? `${Math.round(d.workedMinutes / 6) / 10} h` : '—'}</b>
                {flagged ? <Flag>{flags.length}</Flag> : null}
              </button>
            </div>
          );
        return (
          <div key={date}>
            <div
              className={flagged ? 'blk red' : 'blk'}
              style={{ background: color, cursor: onPick ? 'pointer' : undefined }}
              onClick={onPick ? () => onPick(date) : undefined}
              role={onPick ? 'button' : undefined}
              tabIndex={onPick ? 0 : undefined}
              onKeyDown={
                onPick
                  ? (e) => {
                      if (e.key === 'Enter') onPick(date);
                    }
                  : undefined
              }
            >
              {showPlan && d.planned ? (
                <span className="plan-line">
                  {t('Plan {start}–{end}', {
                    start: d.planned.startTime,
                    end: d.planned.endTime,
                  })}
                  {d.planned.endDate !== d.planned.startDate
                    ? ` (${t('ends {date}', { date: formatDate(d.planned.endDate) })})`
                    : ''}
                </span>
              ) : null}
              {d.sessions.map((s, i) => (
                <span key={i} className="punch-session">
                  <b>
                    {formatTime(s.startedAt)}–
                    {s.endedAt ? formatTime(s.endedAt) : s.status === 'ended' ? '?' : t('now')}
                  </b>
                  {/* Decided 2026-11-28: each pause and return, so the day's punches read in order. */}
                  <PunchSteps events={s.events} />
                </span>
              ))}
              {d.workedMinutes ? (
                <span>{t('{time} worked', { time: formatMinutes(d.workedMinutes) })}</span>
              ) : null}
              {flags.map((f) => (
                <Flag key={f.code}>{flagText(f)}</Flag>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}

/**
 * Decided 2026-11-28: the punches of one shift in order: started, each pause and back, ended.
 * Just a start and an end are already in the time range above, so only pauses are listed.
 */
function PunchSteps({ events }: { events: Day['sessions'][number]['events'] }) {
  const steps: string[] = [];
  let paused = false;
  for (const e of events) {
    // Decided 2026-11-29: a punch pressed away from the bakery is marked.
    const away = e.outsideBakery ? ` (${t('outside')})` : '';
    if (e.eventType === 'pause') {
      steps.push(t('paused {time}', { time: formatTime(e.occurredAt) }) + away);
      paused = true;
    } else if (e.eventType === 'start' && paused) {
      steps.push(t('back {time}', { time: formatTime(e.occurredAt) }) + away);
      paused = false;
    } else if (e.eventType === 'end' && away) {
      steps.push(t('ended {time}', { time: formatTime(e.occurredAt) }) + away);
    }
  }
  if (!steps.length) return null;
  return <span className="punch-steps">{steps.join(' · ')}</span>;
}

/** SHF-5: approve or reject an employee's correction request. */
function PunchRequests() {
  const { data, reload } = useApi<{ items: ChangeReq[] }>(
    '/punch-change-requests?status=pending',
    60_000,
  );
  const [err, setErr] = useState<ApiError | null>(null);
  if (!data?.items.length) return null;
  async function decide(id: string, decision: 'approve' | 'reject') {
    setErr(null);
    try {
      await post(`/punch-change-requests/${id}/decision`, { decision });
      reload();
    } catch (e) {
      setErr(e as ApiError);
    }
  }
  return (
    <section className="card">
      <h2>{t('Punch corrections waiting')}</h2>
      <ErrorBox error={err} />
      {data.items.map((r) => (
        <div key={r.id} className="row between wrap">
          <span>
            <b>{r.employee.name}</b> · {formatDate(r.shiftDate)}: {formatTime(r.original.start)}–
            {formatTime(r.original.end) || '?'} →{' '}
            <b>
              {formatTime(r.requested.start)}–{formatTime(r.requested.end)}
            </b>
            {r.reason ? <span className="muted small"> · “{r.reason}”</span> : null}
          </span>
          <span className="row">
            <button className="btn" onClick={() => decide(r.id, 'approve')}>
              {t('Approve')}
            </button>
            <button className="btn ghost" onClick={() => decide(r.id, 'reject')}>
              {t('Reject')}
            </button>
          </span>
        </div>
      ))}
    </section>
  );
}

/** SHF-1: weekly plan per employee; an end time before the start ends on the next day. */
function PlanEditor() {
  const { data, error, reload } = useApi<{ items: Plan[] }>('/shifts');
  const [who, setWho] = useState<string>('');
  const [rows, setRows] = useState<Record<number, { on: boolean; start: string; end: string }>>({});
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  /** The saved plan of one person as editor rows. */
  const savedRows = (id: string) => {
    const plan = data?.items.find((p) => p.employee.id === id);
    return Object.fromEntries(
      Array.from({ length: 7 }, (_, wd) => {
        const d = plan?.days.find((x) => x.weekday === wd);
        return [wd, { on: Boolean(d), start: d?.startTime ?? '08:00', end: d?.endTime ?? '17:00' }];
      }),
    ) as Record<number, { on: boolean; start: string; end: string }>;
  };
  useEffect(() => {
    setRows(savedRows(who));
  }, [who, data]);
  /**
   * Decided 2026-11-30: the editor says whether what is on screen is saved. Nothing saves by
   * itself; changes not saved yet are marked, and choosing another person asks first.
   */
  const shape = (r: Record<number, { on: boolean; start: string; end: string }>) =>
    JSON.stringify(
      Array.from({ length: 7 }, (_, wd) => (r[wd]?.on ? [r[wd]!.start, r[wd]!.end] : null)),
    );
  const dirty =
    Boolean(who) && Object.keys(rows).length > 0 && shape(rows) !== shape(savedRows(who));
  const nameOf = (id: string) => data?.items.find((p) => p.employee.id === id)?.employee.name ?? '';

  async function save(): Promise<boolean> {
    setErr(null);
    setBusy(true);
    try {
      const days = Object.entries(rows)
        .filter(([, r]) => r.on)
        .map(([wd, r]) => ({ weekday: Number(wd), startTime: r.start, endTime: r.end }));
      await put('/shifts', { employeeId: who, days });
      toast.ok(t('Weekly plan saved'), nameOf(who));
      reload();
      return true;
    } catch (e) {
      setErr(e as ApiError);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function choose(next: string) {
    if (dirty) {
      const ok = await confirmAction(
        t('{name}’s weekly plan has changes that are not saved.', { name: nameOf(who) }),
        { confirmLabel: t('Save and continue') },
      );
      // Cancel keeps this person open with the changes.
      if (!ok || !(await save())) return;
    }
    setWho(next);
  }
  // Leaving the page with changes not saved asks too.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  return (
    <section className="card">
      <h2>{t('Weekly plan')}</h2>
      <ErrorBox error={error ?? err} />
      <Select
        people
        className="input"
        value={who}
        onChange={(e) => void choose(e.target.value)}
        aria-label={t('Employee')}
      >
        <option value="">{t('Choose an employee')}</option>
        {data?.items.map((p) => (
          <option key={p.employee.id} value={p.employee.id}>
            {p.employee.title ? `${p.employee.name} · ${p.employee.title}` : p.employee.name}
          </option>
        ))}
      </Select>
      {who ? (
        <>
          {[1, 2, 3, 4, 5, 6, 0].map((wd) => {
            const r = rows[wd];
            if (!r) return null;
            const night = r.on && r.end <= r.start;
            return (
              <div key={wd} className="row wrap">
                <label className="row" style={{ width: 90 }}>
                  <input
                    type="checkbox"
                    checked={r.on}
                    onChange={(e) => setRows({ ...rows, [wd]: { ...r, on: e.target.checked } })}
                  />
                  {t(WEEKDAYS[wd])}
                </label>
                <input
                  className="input"
                  type="time"
                  disabled={!r.on}
                  value={r.start}
                  onChange={(e) => setRows({ ...rows, [wd]: { ...r, start: e.target.value } })}
                  aria-label={`${t(WEEKDAYS[wd])} start`}
                />
                <input
                  className="input"
                  type="time"
                  disabled={!r.on}
                  value={r.end}
                  onChange={(e) => setRows({ ...rows, [wd]: { ...r, end: e.target.value } })}
                  aria-label={`${t(WEEKDAYS[wd])} end`}
                />
                {night ? <span className="pill blue">{t('Ends next day')}</span> : null}
              </div>
            );
          })}
          <div className={dirty ? 'save-bar dirty' : 'save-bar'} data-testid="plan-save-bar">
            {dirty ? (
              <>
                <span className="save-state">● {t('Not saved yet')}</span>
                <button className="btn" disabled={busy} onClick={() => void save()}>
                  {busy ? t('Saving…') : t('Save plan')}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={busy}
                  onClick={() => setRows(savedRows(who))}
                >
                  {t('Undo changes')}
                </button>
              </>
            ) : (
              <span className="save-state">✓ {t('This is the saved plan')}</span>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}

/** SHF-5: an employee asks the admin to correct a shift. */
function MyChangeRequest() {
  const [date, setDate] = useState(today());
  const [start, setStart] = useState('08:00');
  // Decided 2026-11-29: "Forgot to end shift?" opens this with the day and start filled in.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const day = q.get('correct');
    if (!day) return;
    setDate(day);
    const from = q.get('start');
    if (from && /^\d{2}:\d{2}$/.test(from)) setStart(from);
    setTimeout(
      () =>
        document
          .getElementById('ask-correction')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      300,
    );
  }, []);
  const [end, setEnd] = useState('17:00');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);

  async function send() {
    setErr(null);
    setMsg(null);
    try {
      const endDate = end <= start ? addDays(date, 1) : date;
      // Times are the organization's (Seoul, UTC+9, no daylight saving).
      await post('/punch-change-requests', {
        shiftDate: date,
        requestedStart: new Date(`${date}T${start}:00+09:00`).toISOString(),
        requestedEnd: new Date(`${endDate}T${end}:00+09:00`).toISOString(),
        reason: reason.trim(),
      });
      setMsg(t('Sent to your admin.'));
      setReason('');
    } catch (e) {
      setErr(e as ApiError);
    }
  }
  return (
    <section className="card" id="ask-correction">
      <h2>{t('Ask for a correction')}</h2>
      <p className="muted small">
        {t('Forgot to punch? Tell your admin the real times. Nothing changes until they approve.')}
      </p>
      <ErrorBox error={err} />
      <div className="row wrap">
        <input
          className="input"
          type="date"
          value={date}
          max={today()}
          onChange={(e) => setDate(e.target.value)}
          aria-label={t('Shift date')}
        />
        <input
          className="input"
          type="time"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          aria-label={t('Start')}
        />
        <input
          className="input"
          type="time"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
          aria-label={t('End')}
        />
      </div>
      <label className="field">
        {t('Reason')}
        <textarea value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
      </label>
      <div className="row">
        <button className="btn" disabled={!reason.trim()} onClick={send}>
          {t('Send')}
        </button>
        <Flash msg={msg} />
      </div>
    </section>
  );
}

/** Times are entered in the organization's time zone (Seoul, UTC+9, no daylight saving). */
const toLocal = (iso: string) =>
  new Date(new Date(iso).getTime() + 9 * 3_600_000).toISOString().slice(0, 16);
const fromLocal = (v: string) => new Date(`${v}:00+09:00`).toISOString();

/** SHF-4: the admin corrects or adds punches; every change is audited and shown to the employee. */
function PunchEditor({
  employees,
  pick,
  onChange,
}: {
  employees: { id: string; name: string }[];
  pick: { employeeId: string; date: string } | null;
  onChange: () => void;
}) {
  const [who, setWho] = useState('');
  const [date, setDate] = useState(today());
  // Decided 2026-11-30: changed times not saved yet are kept unless the admin chooses to drop them.
  const pending = useRef(0);
  async function goTo(nextWho: string, nextDate: string) {
    if (pending.current > 0) {
      const ok = await confirmAction(t('Some punch changes are not saved yet. Drop them?'), {
        confirmLabel: t('Drop changes'),
        danger: true,
      });
      if (!ok) return;
    }
    setEdits({});
    setAt('');
    setWho(nextWho);
    setDate(nextDate);
  }
  useEffect(() => {
    if (pick) void goTo(pick.employeeId, pick.date);
  }, [pick]);
  const sheet = useApi<Schemas['Timesheet']>(
    who ? `/punch?from=${date}&to=${date}&employee_id=${who}` : null,
  );
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [type, setType] = useState<'start' | 'pause' | 'end'>('start');
  const [at, setAt] = useState('');
  pending.current = Object.keys(edits).length + (at ? 1 : 0);
  const [err, setErr] = useState<ApiError | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const events = (sheet.data?.days ?? []).flatMap((d) => d.sessions.flatMap((x) => x.events));

  // Decided 2026-12-02: a save clears only what it saved (that row's time, or the added punch's
  // time), so other unsaved changes stay and nothing saved is reported as unsaved.
  async function run(fn: () => Promise<unknown>, done: string, saved?: () => void) {
    setErr(null);
    setMsg(null);
    try {
      await fn();
      setMsg(t(done));
      saved?.();
      sheet.reload();
      onChange();
    } catch (e) {
      setErr(e as ApiError);
    }
  }

  const label = { start: 'Start', pause: 'Pause', end: 'End' } as const;
  // Decided 2026-11-29: a start right after a pause is the Resume button; say so.
  const sorted = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const resumes = new Set(
    sorted
      .filter((e, i) => e.eventType === 'start' && sorted[i - 1]?.eventType === 'pause')
      .map((e) => e.id),
  );
  const nameOf = (ev: (typeof events)[number]) =>
    resumes.has(ev.id) ? 'Resume' : label[ev.eventType];
  return (
    <section className="card" id="punch-editor">
      <h2>{t('Punch card editor')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'Click a day in the calendar, or choose a person and date. Changes are recorded with the old and new time.',
        )}
      </p>
      <div className="row wrap">
        <Select
          people
          className="input"
          value={who}
          onChange={(e) => void goTo(e.target.value, date)}
          aria-label={t('Employee')}
        >
          <option value="">{t('Choose an employee')}</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </Select>
        <input
          className="input"
          type="date"
          value={date}
          onChange={(e) => void goTo(who, e.target.value)}
          aria-label={t('Shift date')}
        />
      </div>
      <ErrorBox error={sheet.error ?? err} />
      <Flash msg={msg} />
      {who && sheet.data ? (
        <>
          {!events.length ? <Empty>{t('No punches on this day.')}</Empty> : null}
          {sorted.map((ev) => (
            <div key={ev.id} className="row wrap">
              <span className="pill" style={{ width: 72, justifyContent: 'center' }}>
                {t(nameOf(ev))}
              </span>
              <input
                className="input"
                type="datetime-local"
                max={toLocal(new Date().toISOString())}
                value={edits[ev.id] ?? toLocal(ev.occurredAt)}
                onChange={(e) => setEdits({ ...edits, [ev.id]: e.target.value })}
                aria-label={t('{what} time', { what: t(nameOf(ev)) })}
              />
              {edits[ev.id] ? (
                <button
                  className="btn"
                  onClick={() =>
                    run(
                      () =>
                        patch(
                          `/punch/${ev.id}`,
                          { occurredAt: fromLocal(edits[ev.id]!) },
                          { ifMatch: ev.version ?? 0 },
                        ),
                      'Punch corrected.',
                      () =>
                        setEdits((cur) => {
                          const next = { ...cur };
                          delete next[ev.id];
                          return next;
                        }),
                    )
                  }
                >
                  {t('Save')}
                </button>
              ) : null}
              {edits[ev.id] ? (
                <span className="save-state unsaved">● {t('Not saved yet')}</span>
              ) : null}
              <span className="muted small">
                {ev.addedByAdmin
                  ? t('Added by an admin')
                  : ev.source === 'admin'
                    ? t('Edited by an admin')
                    : ''}
              </span>
              {/* Decided 2026-12-01: a punch an admin added by mistake can be deleted. */}
              {ev.addedByAdmin ? (
                <button
                  type="button"
                  className="btn ghost small-btn danger"
                  data-testid="delete-punch"
                  aria-label={t('Delete this punch')}
                  onClick={async () => {
                    if (
                      !(await confirmAction(
                        t('Delete this punch ({what} {time})? It stays in the history.', {
                          what: t(nameOf(ev)),
                          time: toLocal(ev.occurredAt).replace('T', ' '),
                        }),
                        { confirmLabel: t('Delete'), danger: true },
                      ))
                    )
                      return;
                    await run(
                      () => del(`/punch/${ev.id}`, { ifMatch: ev.version ?? 0 }),
                      'Punch deleted.',
                      () =>
                        setEdits((cur) => {
                          const next = { ...cur };
                          delete next[ev.id];
                          return next;
                        }),
                    );
                  }}
                >
                  ✕
                </button>
              ) : null}
            </div>
          ))}
          <div
            className="row wrap"
            style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}
          >
            <b>{t('Add a missing punch')}</b>
            <Select
              className="input"
              value={type}
              onChange={(e) => setType(e.target.value as typeof type)}
              aria-label={t('Punch type')}
            >
              <option value="start">{t('Start or resume')}</option>
              <option value="pause">{t('Pause')}</option>
              <option value="end">{t('End')}</option>
            </Select>
            <input
              className="input"
              type="datetime-local"
              max={toLocal(new Date().toISOString())}
              value={at}
              onChange={(e) => setAt(e.target.value)}
              aria-label={t('Punch time')}
            />
            <button
              className="btn ghost"
              disabled={!at}
              onClick={() =>
                run(
                  () =>
                    post('/punch-events', {
                      employeeId: who,
                      eventType: type,
                      occurredAt: fromLocal(at),
                    }),
                  'Punch added.',
                  () => setAt(''),
                )
              }
            >
              {t('Add')}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
