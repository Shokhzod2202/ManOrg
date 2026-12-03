'use client';

import { confirmAction } from '../confirm';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { type ApiError, formatDate, formatMinutes, formatTime, type Schemas } from '../../lib/api';
import { punchError, sendPunch } from '../../lib/punch';
import { askForLocation, locationStatus } from '../../lib/position';
import { ErrorBox } from '../ui';
import { t } from '../../lib/i18n';
import { useApi } from '../../lib/use-api';
import { toast } from '../../lib/toast';

/** Decided 2026-11-30: each punch button says clearly that it worked. */
const DONE = {
  start: 'Shift started',
  pause: 'Shift paused',
  resume: 'Shift resumed',
  end: 'Shift ended',
} as const;

type Card = Schemas['PunchCard'];
const LABEL = { start: 'Start shift', pause: 'Pause', resume: 'Resume', end: 'End shift' } as const;

/** SHF-4: big buttons; the server records the time, never this device. */
export function PunchCard({ card, onChange }: { card: Card; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [locating, setLocating] = useState(false);
  const router = useRouter();
  // Decided 2026-11-30: say when location is off, with a button to switch it on.
  const needsLocation = Boolean(card.needsLocation ?? card.startNeedsLocation);
  const [loc, setLoc] = useState<'granted' | 'denied' | 'prompt' | 'unknown'>('unknown');
  const [howTo, setHowTo] = useState(false);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!needsLocation) return;
    void locationStatus().then(setLoc);
  }, [needsLocation]);
  useEffect(() => {
    if (!locating) return setSeconds(0);
    const id = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [locating]);
  async function turnOn() {
    setHowTo(false);
    const ok = await askForLocation();
    const now = await locationStatus();
    setLoc(now);
    if (ok && now !== 'denied') {
      setError(null);
      toast.ok(t('Location is on'));
    } else setHowTo(true);
  }

  async function punch(action: keyof typeof LABEL) {
    // Decided 2026-11-29: without the day's output, End shift pauses and asks for it first.
    const needsOutput = action === 'end' && card.endNeedsOutput;
    if (
      action === 'end' &&
      !(await confirmAction(
        needsOutput
          ? t(
              'You have not logged your output for this shift. Your shift will be paused until you log it.',
            )
          : t('End your shift now?'),
        { confirmLabel: needsOutput ? t('Pause and log output') : t('End shift') },
      ))
    )
      return;
    setBusy(true);
    setError(null);
    try {
      const res = await sendPunch(
        action,
        Boolean(card.needsLocation ?? card.startNeedsLocation),
        setLocating,
      );
      if (res.endRefused) {
        toast.error(t('Shift paused'), t('Log your output first, then end your shift.'));
        router.push(`/app/output?date=${res.endRefused.shiftDate}&end=1`);
        return;
      }
      toast.ok(t(DONE[action]), formatTime(res.serverTime));
      onChange();
    } catch (e) {
      const err = punchError(e as ApiError, card.startRadiusM);
      setError(err);
      toast.error(t('Not saved'), t(err.message));
      if (err.code === 'LOCATION_NEEDED') void locationStatus().then(setLoc);
    } finally {
      setBusy(false);
    }
  }

  const status =
    card.status === 'working'
      ? t('Working')
      : card.status === 'paused'
        ? t('Paused')
        : t('Not on shift');
  return (
    <section className="card" aria-label={t('Punch card')}>
      <div className="row between wrap">
        <h2>{t('Punch card')}</h2>
        <span
          className={
            card.status === 'working' ? 'pill ok' : card.status === 'paused' ? 'pill warn' : 'pill'
          }
        >
          {status}
        </span>
      </div>
      <div className="clock">
        {card.current ? formatMinutes(card.current.workedMinutes) : formatTime(card.serverTime)}
      </div>
      <p className="muted center small">
        {card.current
          ? t('Started {time}', { time: formatTime(card.current.startedAt) })
          : t('Server time')}
        {card.todayPlan
          ? ` · ${t('Planned {start}–{end}', { start: card.todayPlan.startTime, end: card.todayPlan.endTime })}${card.todayPlan.endDate !== card.todayPlan.startDate ? ` (${t('ends next day')})` : ''}`
          : ` · ${t('No shift planned today')}`}
      </p>
      <ErrorBox error={error} />
      {card.outsideNotice ? <OutsideNotice n={card.outsideNotice} /> : null}
      {locating ? (
        <p className="muted center small" data-testid="locating">
          {t('Checking that you are at the bakery…')} {seconds ? `${seconds} s` : ''}
        </p>
      ) : null}
      {needsLocation && !locating && (loc === 'denied' || error?.code === 'LOCATION_NEEDED') ? (
        <div className="alert stack" style={{ gap: 8 }} data-testid="location-off">
          <b>{t('Location is off for this app')}</b>
          <span className="small">
            {t('Start shift needs your location to check that you are at the bakery.')}
          </span>
          <button type="button" className="btn" onClick={() => void turnOn()}>
            📍 {t('Turn on location')}
          </button>
          {howTo ? (
            <span className="small">
              {t(
                'Your phone did not allow it. Open the phone’s settings: allow Location for this browser (or Telegram), and for this site allow Location. Then come back and press Start shift.',
              )}
            </span>
          ) : null}
        </div>
      ) : null}
      {/* Decided 2026-11-30: a shift paused by End shift waits for the output; say so here. */}
      {card.status === 'paused' && card.endNeedsOutput && card.openShiftDate ? (
        <div className="alert stack" style={{ gap: 6 }} data-testid="needs-output">
          <span>
            {t('Your shift is paused until you log your output for {date}. Then you can end it.', {
              date: formatDate(card.openShiftDate),
            })}
          </span>
          <Link
            className="btn small-btn"
            href={`/app/output?date=${card.openShiftDate}&end=1`}
            style={{ alignSelf: 'flex-start' }}
          >
            {t('Log output and end shift')}
          </Link>
        </div>
      ) : null}
      {/* Decided 2026-12-03: output saved after End shift, but the shift is still open. */}
      {card.status === 'paused' && card.endRequested && !card.endNeedsOutput ? (
        <div className="alert stack" style={{ gap: 6 }} data-testid="end-still-open">
          <span>
            {t('Your output is saved, but your shift is not ended yet. Press End shift.')}
          </span>
        </div>
      ) : null}
      {card.startNeedsLocation && card.allowedActions.includes('start') && !error ? (
        <p className="muted center small">
          {t('Start shift works within {m} m of the bakery.', { m: card.startRadiusM ?? 100 })}
        </p>
      ) : null}
      <div className="punch">
        {card.allowedActions.map((a) => (
          <button
            key={a}
            className={a === 'end' || a === 'pause' ? 'btn big ghost' : 'btn big'}
            disabled={busy}
            onClick={() => punch(a)}
          >
            {t(LABEL[a])}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Decided 2026-11-26: the punch card of an admin who also works shifts, loaded on its own. */
export function MyPunchCard() {
  const { data, error, reload } = useApi<Card>('/punch/card', 30_000);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return null;
  return <PunchCard card={data} onChange={reload} />;
}

/**
 * Decided 2026-11-29: a punch pressed away from the bakery was recorded and the admins were told;
 * "Forgot to end shift?" opens a correction request for that day.
 */
function OutsideNotice({ n }: { n: NonNullable<Card['outsideNotice']> }) {
  const where =
    n.distanceM == null ? t('position unknown') : t('about {d} m away', { d: n.distanceM });
  const time = formatTime(n.occurredAt);
  const label =
    n.action === 'end'
      ? t('Forgot to end shift?')
      : n.action === 'pause'
        ? t('Forgot to pause?')
        : t('Forgot to resume?');
  const what =
    n.action === 'end'
      ? t('Your End shift at {time} was recorded outside the bakery ({where}).', { time, where })
      : n.action === 'pause'
        ? t('Your Pause at {time} was recorded outside the bakery ({where}).', { time, where })
        : t('Your Resume at {time} was recorded outside the bakery ({where}).', { time, where });
  return (
    <div className="alert stack" style={{ gap: 6 }} data-testid="outside-notice">
      <span>
        {what} {t('Your admin was told.')}
      </span>
      <a
        className="btn"
        style={{ alignSelf: 'flex-start' }}
        href={`/app/shifts?correct=${n.shiftDate}&start=${formatTime(n.startedAt)}`}
      >
        {label}
      </a>
    </div>
  );
}
