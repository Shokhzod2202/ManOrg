import { useState } from 'react';
import { RefreshControl } from 'react-native';
import { Card, Choice, H2, Loaded, Page, Pill, Row, t, Txt, useLoad } from '@manorg/app-native';
import { useAgain } from '../lib/again';
import { seoulDate, seoulTime } from '../lib/days';
import { runsIt } from '../lib/menu';
import { useOrg } from '../lib/session';
import { AskCorrection, CorrectionsWaiting } from '../parts/shifts/corrections';
import { ShiftCalendar } from '../parts/shifts/calendar';
import { PunchEditor } from '../parts/shifts/editor';
import { MonthHours } from '../parts/shifts/hours';
import { WeekPlan } from '../parts/shifts/week-plan';
import { PunchCard } from '../parts/punch-card';
import type { ShiftBoard } from '../shared';
import type { PageProps } from './props';

/** Who is on a shift now, a break included. */
function NowIn() {
  const board = useLoad<ShiftBoard>(`/dashboard/shifts?from=${seoulDate(-1)}&to=${seoulDate()}`);
  useAgain(board.reload);
  return (
    <Loaded state={board}>
      {(d) => {
        const inNow = d.employees.flatMap((e) => {
          const s = e.days.flatMap((x) => x.sessions).find((x) => x.status !== 'ended');
          return s ? [{ name: e.employee.name, s }] : [];
        });
        return (
          <Card testID="now-in">
            <Row between>
              <H2>{t('Now in the store')}</H2>
              <Pill kind="ok" label={t('{n} in', { n: inNow.length })} />
            </Row>
            <Txt size={14}>
              {inNow.length
                ? inNow
                    .map(({ name, s }) =>
                      s.status === 'paused'
                        ? t('{name} ({time}, on a break)', { name, time: seoulTime(s.startedAt) })
                        : `${name} (${seoulTime(s.startedAt)})`,
                    )
                    .join(', ')
                : t('Nobody has started a shift.')}
            </Txt>
          </Card>
        );
      }}
    </Loaded>
  );
}

type View = 'calendar' | 'week' | 'hours';

/**
 * Shifts, as on the website: everyone has the calendar and their hours; Managers and staff have
 * their shift card and ask for corrections; admins decide them and edit punches; admins and
 * Managers plan the week.
 */
export function Shifts({ path, bottom }: PageProps) {
  const org = useOrg();
  const admin = org.role === 'admin';
  const plans = runsIt(org);
  const [view, setView] = useState<View>('calendar');
  const [pick, setPick] = useState<{ id: string; name: string; date: string } | null>(null);
  // Goes up after a punch or a correction, so the calendar is read again.
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((v) => v + 1);
  // Pulling down reads the whole page again.
  const [round, setRound] = useState(0);
  const q = /\?correct=([\d-]{10})(?:&start=(\d\d:\d\d))?$/.exec(path);
  const views: { id: View; label: string }[] = [
    { id: 'calendar', label: t('Calendar') },
    ...(plans ? [{ id: 'week' as const, label: t('Week plan') }] : []),
    { id: 'hours', label: admin ? t('Hours') : t('My hours') },
  ];
  return (
    <Page
      bottom={bottom}
      refresh={<RefreshControl refreshing={false} onRefresh={() => setRound((n) => n + 1)} />}
      testID="shifts"
    >
      {admin ? null : <PunchCard key={`p${round}`} onPunched={changed} />}
      {plans ? <NowIn key={`n${round} ${version}`} /> : null}
      {admin ? <CorrectionsWaiting key={`c${round}`} onDecided={changed} /> : null}
      <Choice label={t('Shifts and hours')} value={view} onChange={setView} options={views} />
      {view === 'calendar' ? (
        <>
          <ShiftCalendar
            key={`s${round}`}
            everyone={plans}
            version={version}
            onPick={admin ? (who, date) => setPick({ ...who, date }) : undefined}
          />
          {admin ? null : <AskCorrection asked={q ? { date: q[1]!, start: q[2] ?? null } : null} />}
        </>
      ) : view === 'week' ? (
        <WeekPlan key={`w${round}`} />
      ) : (
        <MonthHours key={`h${round} ${version}`} org={org} />
      )}
      {admin ? <PunchEditor pick={pick} onClose={() => setPick(null)} onChange={changed} /> : null}
    </Page>
  );
}
