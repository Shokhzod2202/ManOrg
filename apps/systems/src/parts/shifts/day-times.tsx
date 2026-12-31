import { View } from 'react-native';
import { C, Muted, Row, t, Txt } from '@manorg/app-native';
import { seoulTime } from '../../lib/days';
import { hoursText, flagLine } from '../../lib/shift-text';
import { flagsShown, type PunchEvent, type ShiftDay } from '../../shared';

/** Each pause and return of one shift, in order; the start and end are in the time range. */
function steps(events: PunchEvent[]): string {
  const said: string[] = [];
  let paused = false;
  for (const e of events) {
    const time = seoulTime(e.occurredAt);
    const away = e.outsideBakery ? ` (${t('away')})` : '';
    if (e.eventType === 'pause') {
      said.push(t('paused {time}', { time }) + away);
      paused = true;
    } else if (e.eventType === 'start' && paused) {
      said.push(t('back {time}', { time }) + away);
      paused = false;
    } else if (e.eventType === 'end' && away) said.push(t('ended {time}', { time }) + away);
  }
  return said.join(' · ');
}

/** One person's day in words: the plan, each shift, the hours, and what differs from the plan. */
export function DayTimes({ day, showPlan }: { day: ShiftDay; showPlan: boolean }) {
  return (
    <View style={{ gap: 4 }}>
      {day.sessions.map((s) => {
        const between = steps(s.events);
        return (
          <View key={s.startedAt}>
            <Row between wrap gap={2}>
              <Txt w={700}>
                {seoulTime(s.startedAt)}–
                {s.endedAt ? seoulTime(s.endedAt) : s.status === 'ended' ? '?' : t('now')}
              </Txt>
              {s === day.sessions.at(-1) && day.workedMinutes ? (
                <Txt w={700}>{t('{time} worked', { time: hoursText(day.workedMinutes) })}</Txt>
              ) : null}
            </Row>
            {between ? <Muted>{between}</Muted> : null}
          </View>
        );
      })}
      {showPlan && day.planned ? (
        <Muted>
          {t('Plan {start}–{end}', { start: day.planned.startTime, end: day.planned.endTime })}
          {day.planned.endDate !== day.planned.startDate ? ` (${t('ends next day')})` : ''}
        </Muted>
      ) : null}
      {flagsShown(day, showPlan).map((f) => (
        <Txt key={`${f.code}-${f.action ?? ''}`} size={13} w={600} color={C.red}>
          {flagLine(f)}
        </Txt>
      ))}
    </View>
  );
}
