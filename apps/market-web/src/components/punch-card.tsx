'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ApiError, get, post } from '../lib/api';
import { intl, mark, t } from '../lib/i18n';
import { hm as hm24 } from '../lib/shift-days';
import { askForLocation, currentPosition, locationStatus, PositionError } from '../lib/position';
import { useLoad } from '../lib/use-load';
import { ConfirmDialog } from './confirm-dialog';
import { ErrorNote, Loaded } from './ui';

/**
 * Decided 2026-12-26 (owner): the Bakery app's punch card in the store app, on Today and on
 * Shifts. The server decides which buttons there are and records the time (CLAUDE.md rule 3).
 */
type PunchAction = 'start' | 'pause' | 'resume' | 'end';
interface PlannedShift {
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
}
export interface Card {
  serverTime: string;
  status: 'off' | 'working' | 'paused';
  needsLocation?: boolean;
  startNeedsLocation?: boolean;
  startRadiusM?: number;
  allowedActions: PunchAction[];
  current: { startedAt: string; workedMinutes: number } | null;
  todayPlan: PlannedShift | null;
  /** The latest punch made away from the workplace, until a correction of that day is asked for. */
  outsideNotice?: {
    action: PunchAction;
    occurredAt: string;
    distanceM: number | null;
    shiftDate: string;
    startedAt: string;
  } | null;
}

const LABEL: Record<PunchAction, string> = {
  start: mark('Start shift'),
  pause: mark('Pause'),
  resume: mark('Resume'),
  end: mark('End shift'),
};
const DONE: Record<PunchAction, string> = {
  start: mark('Shift started'),
  pause: mark('Shift paused'),
  resume: mark('Shift resumed'),
  end: mark('Shift ended'),
};

const hm = (iso: string) =>
  new Date(iso).toLocaleTimeString(intl(), {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
  });

/** 85 → "85 m", 1112 → "1.1 km". */
export function distanceText(m: number): string {
  if (!Number.isFinite(m)) return '?';
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

/** What went wrong with a punch, in the person's language, with the distance when it applies. */
export function punchMessage(e: unknown, radiusM?: number): string {
  if (e instanceof PositionError)
    return e.reason === 'denied'
      ? t('Allow this app to use your location, then try Start shift again.')
      : t('Your location could not be found. Go outside or turn on location, then try again.');
  if (!(e instanceof ApiError)) return t('Something went wrong. Try again.');
  if (e.code === 'TOO_FAR_FROM_BAKERY')
    return t(
      'You are not at your workplace: about {d} away. Start your shift within {m} m of it.',
      {
        d: distanceText(Number(e.fields.distanceM?.[0])),
        m: e.fields.radiusM?.[0] ?? radiusM ?? 100,
      },
    );
  if (e.code === 'LOCATION_NEEDED')
    return t('Allow this app to use your location, then try Start shift again.');
  return e.message;
}

/**
 * One punch. Only Start shift needs the position to go ahead; pause, resume and end without it
 * are recorded as away from the workplace, so nobody is ever stuck on shift.
 */
async function sendPunch(action: PunchAction, needsLocation: boolean): Promise<Card> {
  let location: { latitude: number; longitude: number; accuracy?: number } | undefined;
  if (needsLocation) {
    try {
      location = await currentPosition(action === 'start' ? 20_000 : 8_000);
    } catch (e) {
      if (action === 'start') throw e;
    }
  }
  return post<Card>(
    '/punch',
    { action, ...(location ? { location } : {}) },
    { idempotencyKey: crypto.randomUUID() },
  );
}

/** Bakery app (decided 2026-11-29): a punch made away from the workplace, with a way to correct it. */
function AwayNotice({ n }: { n: NonNullable<Card['outsideNotice']> }) {
  const time = hm(n.occurredAt);
  return (
    <div className="stack" style={{ gap: 4 }} data-testid="away-notice">
      <span className="small">
        {n.action === 'end'
          ? t('Your End shift at {time} was recorded away from the workplace.', { time })
          : n.action === 'pause'
            ? t('Your Pause at {time} was recorded away from the workplace.', { time })
            : t('Your Resume at {time} was recorded away from the workplace.', { time })}
      </span>
      <Link href={`/app/shifts?correct=${n.shiftDate}&start=${hm24(n.startedAt)}`}>
        {n.action === 'end' ? t('Forgot to end shift?') : t('Ask for a correction')}
      </Link>
    </div>
  );
}

export function PunchCard({ title }: { title: string }) {
  const card = useLoad(() => get<Card>('/punch/card'));
  const [busy, setBusy] = useState<PunchAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locationOff, setLocationOff] = useState(false);
  const [howTo, setHowTo] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const needsLocation = Boolean(card.data?.needsLocation ?? card.data?.startNeedsLocation);

  // Decided 2026-11-30 (Bakery app): say when location is off, with a button to switch it on.
  useEffect(() => {
    if (needsLocation) void locationStatus().then((s) => setLocationOff(s === 'denied'));
    else setLocationOff(false);
  }, [needsLocation]);

  async function punch(action: PunchAction) {
    if (busy) return;
    setBusy(action);
    setError(null);
    setDone(null);
    try {
      const next = await sendPunch(action, needsLocation);
      card.setData(next);
      setDone(`${t(DONE[action])} · ${hm(next.serverTime)}`);
    } catch (e) {
      setError(punchMessage(e, card.data?.startRadiusM));
      if (
        (e instanceof PositionError && e.reason === 'denied') ||
        (e instanceof ApiError && e.code === 'LOCATION_NEEDED')
      )
        setLocationOff(true);
      // Punched on another phone meanwhile: show the buttons that are right now.
      if (e instanceof ApiError && e.code === 'PUNCH_NOT_ALLOWED') void card.reload();
    } finally {
      setBusy(null);
      setEnding(false);
    }
  }

  async function turnOn() {
    setHowTo(false);
    const ok = await askForLocation();
    if (ok && (await locationStatus()) !== 'denied') {
      setLocationOff(false);
      setError(null);
    } else setHowTo(true);
  }

  return (
    <Loaded state={card}>
      {(c) => (
        <section className="card stack punch-card" data-testid="punch-card" aria-label={title}>
          <div className="row between">
            <h2 style={{ margin: 0 }}>{title}</h2>
            <span
              className={`pill ${c.status === 'working' ? 'ok' : c.status === 'paused' ? 'warn' : 'grey'}`}
              data-testid="punch-status"
            >
              {c.status === 'working'
                ? t('Working')
                : c.status === 'paused'
                  ? t('Paused')
                  : t('Not on shift')}
            </span>
          </div>
          <div className="punch-clock">
            <b>
              {c.current
                ? t('{h} h {m} min', {
                    h: Math.floor(c.current.workedMinutes / 60),
                    m: String(c.current.workedMinutes % 60).padStart(2, '0'),
                  })
                : hm(c.serverTime)}
            </b>
            <span className="muted small">
              {c.current
                ? t('Started {time}', { time: hm(c.current.startedAt) })
                : t('Server time')}
              {' · '}
              {c.todayPlan
                ? t('Planned {start}–{end}', {
                    start: c.todayPlan.startTime,
                    end: c.todayPlan.endTime,
                  }) +
                  (c.todayPlan.endDate !== c.todayPlan.startDate ? ` (${t('ends next day')})` : '')
                : t('No shift planned today')}
            </span>
          </div>
          {busy && needsLocation ? (
            <span className="muted small" role="status">
              {t('Checking where you are…')}
            </span>
          ) : null}
          {needsLocation && locationOff && !busy ? (
            <div className="stack" data-testid="location-off">
              <span className="small">
                <b>{t('Location is off for this app')}</b>
                {'. '}
                {t('Start shift needs your location to check that you are at your workplace.')}
              </span>
              <button type="button" className="ghost" onClick={() => void turnOn()}>
                {t('Turn on location')}
              </button>
              {howTo ? (
                <span className="small">
                  {t(
                    'Your phone did not allow it. Open the phone’s settings and allow Location for this browser (or Telegram) and this site. Then come back and press Start shift.',
                  )}
                </span>
              ) : null}
            </div>
          ) : needsLocation && c.allowedActions.includes('start') && !error && !busy ? (
            <span className="muted small">
              {t('Start shift works within {m} m of your workplace.', { m: c.startRadiusM ?? 100 })}
            </span>
          ) : null}
          <ErrorNote error={error} />
          {c.outsideNotice ? <AwayNotice n={c.outsideNotice} /> : null}
          {done ? (
            <span className="small punch-done" role="status">
              {done}
            </span>
          ) : null}
          <div className="punch-actions">
            {c.allowedActions.map((a) => (
              <button
                key={a}
                type="button"
                className={a === 'pause' || a === 'end' ? 'ghost' : ''}
                disabled={busy !== null}
                data-testid={`punch-${a}`}
                onClick={() => (a === 'end' ? setEnding(true) : void punch(a))}
              >
                {t(LABEL[a])}
              </button>
            ))}
          </div>
          {ending ? (
            <ConfirmDialog
              title={t('End shift')}
              line={t('End your shift now?')}
              confirmLabel={t('End shift')}
              busy={busy !== null}
              onConfirm={() => void punch('end')}
              onCancel={() => setEnding(false)}
            />
          ) : null}
        </section>
      )}
    </Loaded>
  );
}
