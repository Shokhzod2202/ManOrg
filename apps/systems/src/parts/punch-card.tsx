import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import {
  api,
  ApiError,
  bad,
  Btn,
  C,
  Card,
  ErrorNote,
  good,
  H2,
  LinkBtn,
  Loaded,
  messageOf,
  Muted,
  Notice,
  Pill,
  Row,
  t,
  Txt,
  useLoad,
  whereAmI,
} from '@manorg/app-native';
import { dayText, seoulTime } from '../lib/days';
import { useOpen } from '../lib/open';
import { mark } from '../shared';

type Action = 'start' | 'pause' | 'resume' | 'end';
interface PunchState {
  serverTime: string;
  status: 'off' | 'working' | 'paused';
  needsLocation?: boolean;
  startNeedsLocation?: boolean;
  startRadiusM?: number;
  allowedActions: Action[];
  current: { startedAt: string; workedMinutes: number } | null;
  todayPlan: { startDate: string; endDate: string; startTime: string; endTime: string } | null;
  /** A producer's staff log the day's output before the shift can end. */
  endNeedsOutput?: boolean;
  endRequested?: boolean;
  openShiftDate?: string | null;
  endRefused?: { shiftDate: string } | null;
  outsideNotice?: {
    action: Action;
    occurredAt: string;
    shiftDate: string;
    startedAt: string;
  } | null;
}

const LABEL: Record<Action, string> = {
  start: mark('Start shift'),
  pause: mark('Pause'),
  resume: mark('Resume'),
  end: mark('End shift'),
};
const DONE: Record<Action, string> = {
  start: mark('Shift started'),
  pause: mark('Shift paused'),
  resume: mark('Shift resumed'),
  end: mark('Shift ended'),
};

/** 85 → "85 m", 1112 → "1.1 km". */
export const distanceText = (m: number): string =>
  !Number.isFinite(m) ? '?' : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;

function why(e: unknown, radiusM?: number): string {
  if (!(e instanceof ApiError) || e.code !== 'TOO_FAR_FROM_BAKERY') return messageOf(e);
  return t('You are not at your workplace: about {d} away. Start your shift within {m} m of it.', {
    d: distanceText(Number(e.fields.distanceM?.[0])),
    m: e.fields.radiusM?.[0] ?? radiusM ?? 100,
  });
}

/**
 * Start, pause, resume and end. The server decides which buttons there are and records the time,
 * so this needs a connection. The phone's place is read only for a press, and only where the
 * workplace checks it; it is not kept.
 */
export function PunchCard({ onPunched }: { onPunched?: () => void } = {}) {
  const card = useLoad<PunchState>('/punch/card');
  const open = useOpen();
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locationOff, setLocationOff] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const c = card.data;
  const needsPlace = Boolean(c?.needsLocation ?? c?.startNeedsLocation);

  useEffect(() => {
    if (!needsPlace) return setLocationOff(false);
    void whereAmI(false).then((p) => setLocationOff(p === 'denied'));
  }, [needsPlace]);

  const reload = card.reload;
  const setData = card.setData;
  const punch = useCallback(
    async (action: Action) => {
      setBusy(action);
      setError(null);
      setDone(null);
      try {
        let location: { latitude: number; longitude: number; accuracy?: number } | undefined;
        if (needsPlace) {
          const p = await whereAmI(true);
          if (p && typeof p === 'object')
            location = { latitude: p.lat, longitude: p.lng, accuracy: p.accuracy };
          // Only a start is refused without a place, so nobody is ever stuck on a shift.
          else if (action === 'start') {
            setLocationOff(p === 'denied');
            setError(
              p === 'denied'
                ? t('Allow this app to use your location, then try Start shift again.')
                : t(
                    'Your location could not be found. Go outside or turn on location, then try again.',
                  ),
            );
            return;
          }
        }
        const next = await api.post<PunchState>(
          '/punch',
          { action, ...(location ? { location } : {}) },
          { idempotencyKey: Crypto.randomUUID() },
        );
        setData(next);
        onPunched?.();
        if (next.endRefused) {
          open(`/app/output?date=${next.endRefused.shiftDate}&end=1`);
          return;
        }
        good();
        setDone(`${t(DONE[action])} · ${seoulTime(next.serverTime)}`);
      } catch (e) {
        bad();
        setError(why(e, c?.startRadiusM));
        // Pressed on another phone meanwhile: show the buttons that are right now.
        if (e instanceof ApiError && e.code === 'PUNCH_NOT_ALLOWED') void reload();
      } finally {
        setBusy(null);
      }
    },
    [needsPlace, setData, reload, open, onPunched, c?.startRadiusM],
  );

  const press = (a: Action) => {
    if (a !== 'end') return void punch(a);
    const output = c?.endNeedsOutput;
    Alert.alert(
      t('End your shift now?'),
      output
        ? t(
            'You have not logged your output for this shift. Your shift will be paused until you log it.',
          )
        : undefined,
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: output ? t('Pause and log output') : t('End shift'),
          onPress: () => void punch('end'),
        },
      ],
    );
  };

  return (
    <Loaded state={card}>
      {(s) => (
        <Card testID="punch-card">
          <Row between>
            <H2>{t('My shift')}</H2>
            <Pill
              kind={s.status === 'working' ? 'ok' : s.status === 'paused' ? 'warn' : 'grey'}
              label={
                s.status === 'working'
                  ? t('Working')
                  : s.status === 'paused'
                    ? t('Paused')
                    : t('Not on shift')
              }
            />
          </Row>
          <View style={{ alignItems: 'center', gap: 2 }}>
            <Txt size={34} w={800} testID="punch-clock">
              {s.current
                ? t('{h} h {m} min', {
                    h: Math.floor(s.current.workedMinutes / 60),
                    m: String(s.current.workedMinutes % 60).padStart(2, '0'),
                  })
                : seoulTime(s.serverTime)}
            </Txt>
            <Muted center>
              {s.current
                ? t('Started {time}', { time: seoulTime(s.current.startedAt) })
                : t('Server time')}
              {' · '}
              {s.todayPlan
                ? t('Planned {start}–{end}', {
                    start: s.todayPlan.startTime,
                    end: s.todayPlan.endTime,
                  }) +
                  (s.todayPlan.endDate !== s.todayPlan.startDate ? ` (${t('ends next day')})` : '')
                : t('No shift planned today')}
            </Muted>
          </View>
          {busy && needsPlace ? <Muted center>{t('Checking where you are…')}</Muted> : null}
          {needsPlace && locationOff && !busy ? (
            <Notice testID="location-off">
              <Txt size={14} w={600} color={C.goldInk}>
                {t('Location is off for this app')}.{' '}
                {t('Start shift needs your location to check that you are at your workplace.')}
              </Txt>
              <Btn
                small
                kind="ghost"
                icon="locate"
                label={t('Turn on location')}
                onPress={() =>
                  void whereAmI(true).then((p) =>
                    p === 'denied' ? Linking.openSettings() : setLocationOff(false),
                  )
                }
              />
            </Notice>
          ) : needsPlace && s.allowedActions.includes('start') && !error && !busy ? (
            <Muted center>
              {t('Start shift works within {m} m of your workplace.', { m: s.startRadiusM ?? 100 })}
            </Muted>
          ) : null}
          {s.status === 'paused' && s.endNeedsOutput && s.openShiftDate ? (
            <Notice testID="needs-output">
              <Txt size={14} w={600} color={C.goldInk}>
                {t(
                  'Your shift is paused until you log your output for {date}. Then you can end it.',
                  { date: dayText(s.openShiftDate) },
                )}
              </Txt>
              <Btn
                small
                label={t('Log output and end shift')}
                onPress={() => open(`/app/output?date=${s.openShiftDate}&end=1`)}
              />
            </Notice>
          ) : null}
          {s.status === 'paused' && s.endRequested && !s.endNeedsOutput ? (
            <Notice>
              {t('Your output is saved, but your shift is not ended yet. Press End shift.')}
            </Notice>
          ) : null}
          {s.outsideNotice ? <Away n={s.outsideNotice} /> : null}
          <ErrorNote error={error} />
          {done ? (
            <Txt size={14} w={700} color={C.ok} center accessibilityLiveRegion="polite">
              {done}
            </Txt>
          ) : null}
          <Row gap={10}>
            {s.allowedActions.map((a) => (
              <Btn
                key={a}
                testID={`punch-${a}`}
                kind={a === 'pause' || a === 'end' ? 'ghost' : 'primary'}
                label={t(LABEL[a])}
                busy={busy === a}
                disabled={busy !== null || card.savedAt !== null}
                onPress={() => press(a)}
                style={{ flex: 1, minHeight: 56 }}
              />
            ))}
          </Row>
          {card.savedAt ? <Muted center>{t('Shift buttons need a connection.')}</Muted> : null}
        </Card>
      )}
    </Loaded>
  );
}

/** A press made away from the workplace, with the way to correct it. */
function Away({ n }: { n: NonNullable<PunchState['outsideNotice']> }) {
  const open = useOpen();
  const time = seoulTime(n.occurredAt);
  return (
    <Notice testID="away-notice">
      <Txt size={14} w={600} color={C.goldInk}>
        {n.action === 'end'
          ? t('Your End shift at {time} was recorded away from the workplace.', { time })
          : n.action === 'pause'
            ? t('Your Pause at {time} was recorded away from the workplace.', { time })
            : t('Your Resume at {time} was recorded away from the workplace.', { time })}
      </Txt>
      <LinkBtn
        label={n.action === 'end' ? t('Forgot to end shift?') : t('Ask for a correction')}
        color={C.goldInk}
        onPress={() => open(`/app/shifts?correct=${n.shiftDate}&start=${seoulTime(n.startedAt)}`)}
      />
    </Notice>
  );
}
