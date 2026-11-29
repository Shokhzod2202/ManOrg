'use client';

import { confirmAction } from '../confirm';
import { useState } from 'react';
import { ApiError, formatMinutes, formatTime, post, type Schemas } from '../../lib/api';
import { currentPosition, PositionError } from '../../lib/position';
import { ErrorBox } from '../ui';
import { t } from '../../lib/i18n';
import { useApi } from '../../lib/use-api';

type Card = Schemas['PunchCard'];
const LABEL = { start: 'Start shift', pause: 'Pause', resume: 'Resume', end: 'End shift' } as const;

/** SHF-4: big buttons; the server records the time, never this device. */
export function PunchCard({ card, onChange }: { card: Card; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [locating, setLocating] = useState(false);

  async function punch(action: keyof typeof LABEL) {
    if (
      action === 'end' &&
      !(await confirmAction(t('End your shift now?'), { confirmLabel: t('End shift') }))
    )
      return;
    setBusy(true);
    setError(null);
    try {
      // Decided 2026-11-29: every punch button sends where the phone is; only Start shift needs
      // it to go ahead. Pause, resume and end without it are recorded as outside the bakery.
      let location: { latitude: number; longitude: number; accuracy?: number } | undefined;
      if (card.needsLocation ?? card.startNeedsLocation) {
        setLocating(true);
        try {
          location = await currentPosition();
        } catch (e) {
          if (action === 'start')
            throw new ApiError(
              0,
              'LOCATION_NEEDED',
              e instanceof PositionError && e.reason === 'denied'
                ? t('Allow this app to use your location, then try Start shift again.')
                : t(
                    'Your location could not be found. Go outside or turn on location, then try again.',
                  ),
            );
        } finally {
          setLocating(false);
        }
      }
      await post(
        '/punch',
        { action, ...(location ? { location } : {}) },
        { idempotencyKey: crypto.randomUUID() },
      );
      onChange();
    } catch (e) {
      const err = e as ApiError;
      // Decided 2026-11-29: said in the person's language, with the distance.
      if (err.code === 'TOO_FAR_FROM_BAKERY')
        setError(
          new ApiError(
            err.status,
            err.code,
            t('You are about {d} m from the bakery. Start your shift within {m} m of it.', {
              d: err.fields?.distanceM?.[0] ?? '?',
              m: err.fields?.radiusM?.[0] ?? card.startRadiusM ?? 100,
            }),
          ),
        );
      else if (err.code === 'LOCATION_NEEDED' && err.status !== 0)
        setError(
          new ApiError(
            err.status,
            err.code,
            t('Allow this app to use your location, then try Start shift again.'),
          ),
        );
      else setError(err);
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
        <p className="muted center small">{t('Checking that you are at the bakery…')}</p>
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
