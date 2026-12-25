'use client';
import { useEffect, useRef, useState } from 'react';
import { del, get, patch, post } from '../lib/api';
import { seoulDate } from '../lib/format';
import { mark, t } from '../lib/i18n';
import {
  dayLabel,
  fromField,
  hm,
  type PunchEvent,
  requestTimes,
  resumeIds,
  type ShiftDay,
  toField,
} from '../lib/shift-days';
import { useAction, useLoad } from '../lib/use-load';
import { ConfirmDialog } from './confirm-dialog';
import { ErrorNote, Loaded } from './ui';

/**
 * Decided 2026-12-26 (owner): punch corrections in the store app as in the Bakery app (SHF-4,
 * SHF-5). Staff and Managers ask; admins decide, and correct or add punches. Every change is
 * audited by the server.
 */
interface Correction {
  id: string;
  employee: { id: string; name: string };
  shiftDate: string;
  original: { start: string | null; end: string | null };
  requested: { start: string; end: string };
  reason: string | null;
}

const times = (start: string | null, end: string | null) =>
  start ? `${hm(start)}–${end ? hm(end) : '?'}` : t('no punch');

/** Admins: the corrections people asked for. Nothing shows when none wait. */
export function CorrectionsWaiting({ onDecided }: { onDecided: () => void }) {
  const list = useLoad(() => get<{ items: Correction[] }>('/punch-change-requests?status=pending'));
  const act = useAction();
  if (!list.data?.items.length) return null;
  const decide = (id: string, decision: 'approve' | 'reject') =>
    act
      .run(() => post(`/punch-change-requests/${id}/decision`, { decision }))
      .then(async (r) => {
        await list.reload();
        if (r !== undefined) onDecided();
      });
  return (
    <section className="card stack" data-testid="corrections">
      <h2 style={{ margin: 0 }}>{t('Shift corrections to decide')}</h2>
      <ErrorNote error={act.error} />
      {list.data.items.map((r) => (
        <div key={r.id} className="correction" data-testid="correction">
          <div>
            <b>{r.employee.name}</b> · {dayLabel(r.shiftDate)}
          </div>
          <div>
            <span className="muted">{times(r.original.start, r.original.end)}</span> →{' '}
            <b>{times(r.requested.start, r.requested.end)}</b>
          </div>
          {r.reason ? <div className="muted small">“{r.reason}”</div> : null}
          <div className="punch-actions">
            <button
              type="button"
              className="ghost"
              disabled={act.busy}
              onClick={() => void decide(r.id, 'reject')}
            >
              {t('Reject')}
            </button>
            <button type="button" disabled={act.busy} onClick={() => void decide(r.id, 'approve')}>
              {t('Approve')}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

/** Staff and Managers: ask an admin to correct a shift. */
export function AskCorrection() {
  const today = seoulDate();
  const [date, setDate] = useState(today);
  const [edited, setEdited] = useState<{ start?: string; end?: string }>({});
  const [reason, setReason] = useState('');
  const [sent, setSent] = useState(false);
  const act = useAction();
  const box = useRef<HTMLElement>(null);
  const mine = useLoad(() => get<{ items: Correction[] }>('/punch-change-requests?status=pending'));
  // The times start on that day's punches, else its plan: a guess in plain sight, to change.
  const day = useLoad(
    async () => ({
      date,
      day: (
        await get<{ employees: { days: ShiftDay[] }[] }>(`/dashboard/me?from=${date}&to=${date}`)
      ).employees[0]?.days.find((x) => x.date === date),
    }),
    [date],
  );
  const known = day.data?.date === date ? day.data.day : undefined;
  const first = known?.sessions[0]?.startedAt;
  const last = known?.sessions.at(-1)?.endedAt;
  const start = edited.start ?? (first ? hm(first) : (known?.planned?.startTime ?? '09:00'));
  const end = edited.end ?? (last ? hm(last) : (known?.planned?.endTime ?? '18:00'));

  // "Forgot to end shift?" on the punch card opens this with the day and the start filled in.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const asked = q.get('correct');
    if (!asked || !/^\d{4}-\d{2}-\d{2}$/.test(asked)) return;
    setDate(asked);
    const from = q.get('start');
    if (from && /^\d{2}:\d{2}$/.test(from)) setEdited({ start: from });
    const timer = setTimeout(
      () => box.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      300,
    );
    return () => clearTimeout(timer);
  }, []);

  async function send() {
    setSent(false);
    const r = await act.run(() =>
      post('/punch-change-requests', {
        shiftDate: date,
        ...requestTimes(date, start, end),
        reason: reason.trim(),
      }),
    );
    if (r === undefined) return;
    setSent(true);
    setReason('');
    setEdited({});
    void mine.reload();
  }

  return (
    <section className="card stack" ref={box} data-testid="ask-correction">
      <h2 style={{ margin: 0 }}>{t('Ask for a correction')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t('Forgot to punch? Tell your admin the real times. Nothing changes until they approve.')}
      </p>
      {mine.data?.items.map((r) => (
        <span key={r.id} className="small" data-testid="my-correction">
          <span className="pill warn">{t('Waiting')}</span> {dayLabel(r.shiftDate)}:{' '}
          {times(r.requested.start, r.requested.end)}
        </span>
      ))}
      <label>
        {t('Shift date')}
        <input
          type="date"
          value={date}
          max={today}
          onChange={(e) => {
            if (!e.target.value) return;
            setDate(e.target.value);
            setEdited({});
          }}
        />
      </label>
      <div className="two-fields">
        <label>
          {t('Start')}
          <input
            type="time"
            value={start}
            onChange={(e) => setEdited({ ...edited, start: e.target.value })}
          />
        </label>
        <label>
          {t('End')}
          <input
            type="time"
            value={end}
            onChange={(e) => setEdited({ ...edited, end: e.target.value })}
          />
        </label>
      </div>
      <label>
        {t('Reason')}
        <textarea
          rows={2}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <ErrorNote error={act.error} />
      {sent ? (
        <span className="small punch-done" role="status">
          {t('Sent to your admin.')}
        </span>
      ) : null}
      <button
        type="button"
        disabled={act.busy || !reason.trim() || !start || !end || start === end}
        onClick={() => void send()}
      >
        {t('Send')}
      </button>
    </section>
  );
}

const KIND = { start: mark('Start'), pause: mark('Pause'), end: mark('End') } as const;

/** Admins: correct, add or take back punches of one person on one day. */
export function PunchEditor({
  people,
  pick,
  onChange,
}: {
  people: { id: string; name: string }[];
  /** The person and day tapped in the calendar; a new object for every tap. */
  pick: { id: string; date: string } | null;
  onChange: () => void;
}) {
  const [who, setWho] = useState('');
  const [date, setDate] = useState(() => seoulDate());
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [kind, setKind] = useState<'start' | 'pause' | 'end'>('start');
  const [at, setAt] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<{ who: string; date: string } | null>(null);
  const [removing, setRemoving] = useState<PunchEvent | null>(null);
  const act = useAction();
  const box = useRef<HTMLElement>(null);
  const sheet = useLoad(
    async () =>
      who
        ? {
            key: `${who} ${date}`,
            events: (
              await get<{ days: ShiftDay[] }>(`/punch?from=${date}&to=${date}&employee_id=${who}`)
            ).days
              .flatMap((d) => d.sessions.flatMap((s) => s.events))
              .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)),
          }
        : null,
    [who, date],
  );
  // Never another person's punches while the chosen one's load.
  const events = sheet.data?.key === `${who} ${date}` ? sheet.data.events : null;
  const resumes = resumeIds(events ?? []);
  const nameOf = (e: PunchEvent) => (resumes.has(e.id) ? t('Resume') : t(KIND[e.eventType]));
  const unsaved = Object.keys(edits).length > 0 || at !== '';

  function open(nextWho: string, nextDate: string) {
    setLeaving(null);
    setEdits({});
    setAt('');
    setDone(null);
    setWho(nextWho);
    setDate(nextDate);
  }
  /** Times typed but not saved are kept unless the admin chooses to drop them. */
  function goTo(nextWho: string, nextDate: string) {
    if (nextWho === who && nextDate === date) return;
    if (unsaved) setLeaving({ who: nextWho, date: nextDate });
    else open(nextWho, nextDate);
  }
  useEffect(() => {
    if (!pick) return;
    goTo(pick.id, pick.date);
    box.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [pick]);

  /** A save clears only what it saved, so other times not saved yet stay. */
  async function run(job: () => Promise<unknown>, said: string, saved: () => void) {
    setDone(null);
    const ok = await act.run(async () => {
      await job();
      return true;
    });
    if (!ok) return;
    saved();
    setDone(said);
    void sheet.reload();
    onChange();
  }
  const drop = (id: string) =>
    setEdits((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => k !== id)));
  const now = toField(new Date().toISOString());
  // A guess in plain sight, to change before Add: that day, never later than now.
  const usual = `${date}T${kind === 'end' ? '18:00' : kind === 'pause' ? '12:00' : '09:00'}`;
  const newAt = at || (usual > now ? now : usual);

  return (
    <section className="card stack" ref={box} data-testid="punch-editor">
      <h2 style={{ margin: 0 }}>{t('Punch card editor')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'Tap a day in the calendar, or choose a person and date. Changes are recorded with the old and new time.',
        )}
      </p>
      <div className="two-fields wide">
        <label>
          {t('Person')}
          <select value={who} onChange={(e) => goTo(e.target.value, date)}>
            <option value="">{t('Choose a person')}</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Shift date')}
          <input
            type="date"
            value={date}
            max={seoulDate()}
            onChange={(e) => (e.target.value ? goTo(who, e.target.value) : undefined)}
          />
        </label>
      </div>
      <ErrorNote error={act.error ?? sheet.error} />
      {done ? (
        <span className="small punch-done" role="status">
          {done}
        </span>
      ) : null}
      {who ? (
        <Loaded state={{ ...sheet, data: events, error: null }}>
          {(list) => (
            <>
              {!list.length ? (
                <span className="muted small">{t('No punches on this day.')}</span>
              ) : null}
              {list.map((e) => (
                <div key={e.id} className="punch-row" data-testid="punch-row">
                  <label>
                    <span>
                      <b>{nameOf(e)}</b>{' '}
                      <span className="muted small">
                        {e.addedByAdmin
                          ? t('Added by an admin')
                          : e.source === 'admin'
                            ? t('Edited by an admin')
                            : ''}
                      </span>
                    </span>
                    <input
                      type="datetime-local"
                      max={now}
                      value={edits[e.id] ?? toField(e.occurredAt)}
                      onChange={(ev) => {
                        const v = ev.target.value;
                        if (!v || v === toField(e.occurredAt)) drop(e.id);
                        else setEdits({ ...edits, [e.id]: v });
                      }}
                    />
                  </label>
                  {edits[e.id] ? (
                    <button
                      type="button"
                      disabled={act.busy}
                      onClick={() =>
                        void run(
                          () =>
                            patch(
                              `/punch/${e.id}`,
                              { occurredAt: fromField(edits[e.id]!) },
                              { ifMatch: e.version ?? 0 },
                            ),
                          t('Punch corrected.'),
                          () => drop(e.id),
                        )
                      }
                    >
                      {t('Save')}
                    </button>
                  ) : e.addedByAdmin ? (
                    <button
                      type="button"
                      className="ghost"
                      data-testid="delete-punch"
                      disabled={act.busy}
                      onClick={() => setRemoving(e)}
                    >
                      {t('Delete')}
                    </button>
                  ) : null}
                </div>
              ))}
              <div className="punch-row add">
                <label>
                  <b>{t('Add a missing punch')}</b>
                  <select
                    value={kind}
                    aria-label={t('Punch type')}
                    onChange={(e) => setKind(e.target.value as typeof kind)}
                  >
                    <option value="start">{t('Start or resume')}</option>
                    <option value="pause">{t('Pause')}</option>
                    <option value="end">{t('End')}</option>
                  </select>
                  <input
                    type="datetime-local"
                    aria-label={t('Punch time')}
                    max={now}
                    value={newAt}
                    onChange={(e) => setAt(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  disabled={!newAt || act.busy}
                  onClick={() =>
                    void run(
                      () =>
                        post('/punch-events', {
                          employeeId: who,
                          eventType: kind,
                          occurredAt: fromField(newAt),
                        }),
                      t('Punch added.'),
                      () => setAt(''),
                    )
                  }
                >
                  {t('Add')}
                </button>
              </div>
            </>
          )}
        </Loaded>
      ) : null}
      {leaving ? (
        <ConfirmDialog
          title={t('Changes not saved')}
          line={t('Some punch changes are not saved yet. Drop them?')}
          confirmLabel={t('Drop changes')}
          onConfirm={() => open(leaving.who, leaving.date)}
          onCancel={() => setLeaving(null)}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={t('Delete this punch?')}
          line={`${nameOf(removing)} · ${toField(removing.occurredAt).replace('T', ' ')}`}
          detail={t('It stays in the history of changes.')}
          confirmLabel={t('Delete')}
          busy={act.busy}
          onConfirm={() =>
            void run(
              () => del(`/punch/${removing.id}`, { ifMatch: removing.version ?? 0 }),
              t('Punch deleted.'),
              () => drop(removing.id),
            ).then(() => setRemoving(null))
          }
          onCancel={() => setRemoving(null)}
        />
      ) : null}
    </section>
  );
}
