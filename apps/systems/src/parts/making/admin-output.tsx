import { useRef, useState } from 'react';
import { RefreshControl, type ScrollViewInstance, View } from 'react-native';
import {
  Btn,
  C,
  Card,
  Empty,
  H1,
  H2,
  LinkBtn,
  Loaded,
  Muted,
  Notice,
  Page,
  Pill,
  Row,
  t,
  Txt,
  useLoad,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { useAgain } from '../../lib/again';
import { dayText, recentDay, seoulDate } from '../../lib/days';
import { flagLine, hoursText } from '../../lib/shift-text';
import type { PageProps } from '../../pages/props';
import { oneDecimal, teamCooking } from '../../shared';
import { DayNav } from '../checkout/bits';
import { Chips } from '../chips';
import { PickField, PickSheet } from '../pick-item';
import { DayEditor } from './day-editor';
import { Efficiency } from './efficiency';
import { OutputDays, Stats } from './output-days';

type View1 = 'latest' | 'day';
type View2 = 'days' | 'efficiency';
type Open = (id: string, view: View2, day?: string) => void;
type OutputDay = Schemas['OutputDay'];

/** An admin's Output: everyone's latest day or one day, and each person day by day. */
export function AdminOutput({ bottom, inTab }: PageProps) {
  const members = useLoad<{ items: Schemas['Member'][] }>('/members');
  const [who, setWho] = useState('');
  const [view, setView] = useState<View1>('latest');
  const [date, setDate] = useState(seoulDate());
  const [personView, setPersonView] = useState<View2>('days');
  const [editDay, setEditDay] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [round, setRound] = useState(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const top = () => scroll.current?.scrollTo({ y: 0, animated: false });
  const open: Open = (id, next, day) => {
    setSaved(null);
    setWho(id);
    setPersonView(next);
    setEditDay(day ?? null);
    top();
  };
  const all = (members.data?.items ?? []).map((m) => ({
    id: m.user.id,
    name: m.displayName || m.user.name,
    listed: m.role === 'employee' && m.status === 'active',
  }));
  const name = all.find((p) => p.id === who)?.name ?? '';
  const editing = Boolean(who && editDay);
  return (
    <Page
      bottom={bottom}
      testID="admin-output"
      scrollRef={scroll}
      // Pulling down would empty the boxes while a day is being corrected.
      refresh={
        editing ? undefined : (
          <RefreshControl refreshing={false} onRefresh={() => setRound((n) => n + 1)} />
        )
      }
    >
      {inTab && !editing ? <H1>{t('Output')}</H1> : null}
      {editing ? (
        <DayEditor
          key={`${who}${editDay}`}
          employeeId={who}
          name={name}
          date={editDay!}
          onDate={(d) => setEditDay(d)}
          onClose={(done) => {
            setSaved(done ? `${t('Output saved')} · ${name}, ${dayText(editDay!)}` : null);
            setEditDay(null);
            top();
          }}
          onOpenPerson={(id, day) => open(id, 'days', day)}
        />
      ) : (
        <>
          {saved ? (
            <Notice kind="ok" testID="output-saved">
              {saved}
            </Notice>
          ) : null}
          <PickField
            label={t('Employee')}
            value={name || t('All employees')}
            onPress={() => setPicking(true)}
            testID="output-who"
          />
          <Chips
            items={
              who
                ? [
                    { id: 'days', label: t('Day by day'), testID: 'view-days' },
                    { id: 'efficiency', label: t('Efficiency'), testID: 'view-efficiency' },
                  ]
                : [
                    { id: 'latest', label: t('Latest'), testID: 'view-latest' },
                    { id: 'day', label: t('By day'), testID: 'view-day' },
                  ]
            }
            on={[who ? personView : view]}
            onPress={(id) => (who ? setPersonView(id as View2) : setView(id as View1))}
          />
          {who && personView === 'days' ? (
            <OutputDays
              key={`${who}${round}`}
              employeeId={who}
              title={name}
              onTop={top}
              onEdit={(day) => open(who, 'days', day)}
            />
          ) : who ? (
            <Efficiency key={`${who}${round}`} employeeId={who} />
          ) : view === 'latest' ? (
            <Latest key={round} onOpen={open} />
          ) : (
            <OneDay key={round} date={date} onDate={setDate} onOpen={open} />
          )}
        </>
      )}
      <PickSheet
        open={picking}
        title={t('Employee')}
        items={[{ id: '', name: t('All employees') }, ...all.filter((p) => p.listed)]}
        chosen={who}
        onPick={(p) => {
          setPicking(false);
          setSaved(null);
          setWho(p.id);
          setEditDay(null);
        }}
        onClose={() => setPicking(false)}
      />
    </Page>
  );
}

/** Worked, items, expected and cleaning of one person's day. */
const DayStats = ({ day, worked }: { day: OutputDay; worked: number }) => (
  <Stats
    items={[
      [t('Worked'), hoursText(worked)],
      [t('Items'), String(oneDecimal(day.creditedQuantity))],
      [t('Expected'), hoursText(Math.round(day.expectedMinutes))],
      [t('Cleaning'), t('{n} min', { n: day.cleaningMinutes })],
    ]}
  />
);

/** Each person's last day with output, latest first. */
function Latest({ onOpen }: { onOpen: Open }) {
  const list = useLoad<Schemas['LatestOutput']>('/dashboard/output-latest');
  useAgain(list.reload);
  return (
    <Loaded state={list} isEmpty={(d) => !d.employees.length} empty={t('No employees yet.')}>
      {(d) => {
        const quiet = d.employees.filter((e) => !e.date);
        return (
          <>
            {d.employees.map((e) =>
              e.date && e.output ? (
                <Card key={e.employee.id} testID="latest-output">
                  <Row between wrap>
                    <LinkBtn
                      label={e.employee.name}
                      onPress={() => onOpen(e.employee.id, 'days')}
                    />
                    <Muted>{recentDay(e.date)}</Muted>
                  </Row>
                  <DayStats day={e.output} worked={e.workedMinutes} />
                  <Row>
                    <Btn
                      small
                      kind="ghost"
                      style={{ flex: 1 }}
                      icon="edit"
                      label={t('Edit')}
                      onPress={() => onOpen(e.employee.id, 'days', e.date!)}
                      testID="latest-edit-output"
                    />
                    <Btn
                      small
                      kind="ghost"
                      style={{ flex: 1 }}
                      label={t('Efficiency')}
                      onPress={() => onOpen(e.employee.id, 'efficiency')}
                    />
                  </Row>
                </Card>
              ) : null,
            )}
            {quiet.length ? (
              <Card>
                <Muted>{t('No output in the last 60 days:')}</Muted>
                <Chips
                  items={quiet.map((e) => ({ id: e.employee.id, label: e.employee.name }))}
                  on={[]}
                  onPress={(id) => onOpen(id, 'days')}
                />
              </Card>
            ) : null}
          </>
        );
      }}
    </Loaded>
  );
}

/** Who made what on one day, with hours and what needs a look. */
function OneDay({
  date,
  onDate,
  onOpen,
}: {
  date: string;
  onDate: (d: string) => void;
  onOpen: Open;
}) {
  const day = useLoad<Schemas['ShiftOutputDashboard']>(`/dashboard/shift-output?date=${date}`);
  useAgain(day.reload);
  return (
    <>
      <DayNav day={date} onDay={onDate} />
      <Loaded state={day}>
        {(d) => {
          const teams = teamCooking(d.employees);
          return (
            <>
              {d.employees.length ? null : (
                <Card>
                  <Empty>{t('No one worked on this day.')}</Empty>
                </Card>
              )}
              {d.employees.map((e) => (
                <Card key={e.employee.id} testID="output-person">
                  <Row between wrap>
                    <Txt w={800} size={16}>
                      {e.employee.name}
                    </Txt>
                    {e.removedOn ? (
                      <Pill kind="warn" label={t('Removed')} />
                    ) : e.onShift ? (
                      <Pill kind="ok" label={t('still on shift')} />
                    ) : null}
                  </Row>
                  {e.flags.length ? (
                    <Row gap={6} wrap>
                      {e.flags.map((f) => (
                        <Pill
                          key={f.code}
                          kind="bad"
                          label={flagLine(f as Parameters<typeof flagLine>[0])}
                        />
                      ))}
                    </Row>
                  ) : null}
                  <DayStats day={e.output} worked={e.workedMinutes} />
                  {/* A shift is counted on the day it started. */}
                  {e.carriedOver ? (
                    <LinkBtn
                      label={
                        e.carriedOver.ongoing
                          ? t('Shift from {date} not ended yet', {
                              date: dayText(e.carriedOver.startedOn),
                            })
                          : t('Night shift from {date}: {time}, counted on that day', {
                              date: dayText(e.carriedOver.startedOn),
                              time: hoursText(e.carriedOver.minutes),
                            })
                      }
                      onPress={() => onDate(e.carriedOver!.startedOn)}
                    />
                  ) : null}
                  {e.removedOn ? null : (
                    <Btn
                      small
                      kind="ghost"
                      icon="edit"
                      label={
                        e.output.personal.length || e.output.team.length
                          ? t('Edit')
                          : t('Log output')
                      }
                      onPress={() => onOpen(e.employee.id, 'days', date)}
                      testID="day-edit-output"
                    />
                  )}
                </Card>
              ))}
              <Card testID="products-made">
                <H2>{t('Products made')}</H2>
                {d.totals.length ? null : <Muted>{t('Nothing logged.')}</Muted>}
                {d.totals.map((p) => (
                  <Line key={p.productId} name={p.name} value={String(p.quantity)} />
                ))}
              </Card>
              {teams.length ? (
                <Card testID="team-lines">
                  <H2>{t('By team')}</H2>
                  {teams.map((l) => (
                    <Line
                      key={l.key}
                      name={l.product}
                      note={`${l.team}: ${l.members.join(', ')}`}
                      value={String(l.quantity)}
                    />
                  ))}
                  <Muted>{t('Counted once; each member is credited an equal share.')}</Muted>
                </Card>
              ) : null}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

/** A name with a number at the end, and a smaller line under the name. */
export const Line = ({
  name,
  note,
  value,
  color,
}: {
  name: string;
  note?: string;
  value: string;
  color?: string;
}) => (
  <Row between style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }}>
    <View style={{ flex: 1 }}>
      <Txt>{name}</Txt>
      {note ? <Muted>{note}</Muted> : null}
    </View>
    <Txt w={800} color={color}>
      {value}
    </Txt>
  </Row>
);
