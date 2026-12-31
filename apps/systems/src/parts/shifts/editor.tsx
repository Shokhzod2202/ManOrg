import { useState } from 'react';
import { Alert, View } from 'react-native';
import {
  api,
  Btn,
  C,
  ErrorNote,
  good,
  H2,
  Icon,
  LinkBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Notice,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { seoulTime } from '../../lib/days';
import { dayLabel } from '../../lib/suppliers';
import { fromField, mark, type PunchEvent, resumeIds, type ShiftDay, toField } from '../../shared';
import { Chips } from '../chips';
import { DateField } from '../date-field';
import { TimeField } from '../time-field';

const KIND = { start: mark('Start'), pause: mark('Pause'), end: mark('End') } as const;
type Kind = keyof typeof KIND;
/** What is being changed: one punch, or a new one. */
interface Draft {
  punch: PunchEvent | null;
  kind: Kind;
  date: string;
  time: string;
  touched: boolean;
}

/** Admins: correct, add or take back the punches of one person on one day. */
export function PunchEditor({
  pick,
  onClose,
  onChange,
}: {
  pick: { id: string; name: string; date: string } | null;
  onClose: () => void;
  onChange: () => void;
}) {
  // The last person stays drawn while the sheet slides away.
  const [shown, setShown] = useState(pick);
  if (pick && pick !== shown) setShown(pick);
  const [draft, setDraft] = useState<Draft | null>(null);
  const leave = (then: () => void) => {
    if (!draft?.touched) return then();
    Alert.alert(t('Changes not saved'), t('Some punch changes are not saved yet. Drop them?'), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Drop changes'), style: 'destructive', onPress: then },
    ]);
  };
  const close = () =>
    leave(() => {
      setDraft(null);
      onClose();
    });
  return (
    <Sheet open={pick !== null} onClose={close} testID="punch-editor">
      {shown ? (
        <Punches
          key={`${shown.id} ${shown.date}`}
          who={shown}
          draft={draft}
          setDraft={setDraft}
          leave={leave}
          onChange={onChange}
        />
      ) : null}
    </Sheet>
  );
}

function Punches({
  who,
  draft,
  setDraft,
  leave,
  onChange,
}: {
  who: { id: string; name: string; date: string };
  draft: Draft | null;
  setDraft: (d: Draft | null) => void;
  leave: (then: () => void) => void;
  onChange: () => void;
}) {
  const sheet = useLoad<{ days: ShiftDay[] }>(
    `/punch?from=${who.date}&to=${who.date}&employee_id=${who.id}`,
  );
  const events = (sheet.data?.days ?? [])
    .flatMap((x) => x.sessions.flatMap((s) => s.events))
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const resumes = resumeIds(events);
  const nameOf = (e: PunchEvent) => (resumes.has(e.id) ? t('Resume') : t(KIND[e.eventType]));
  const act = useAction();
  const [done, setDone] = useState<string | null>(null);
  const run = async (job: () => Promise<unknown>, said: string) => {
    setDone(null);
    const ok = await act.run(async () => {
      await job();
      return true;
    });
    if (!ok) return;
    good();
    setDraft(null);
    setDone(said);
    void sheet.reload();
    onChange();
  };
  const now = toField(new Date().toISOString());
  const edit = (e: PunchEvent) => {
    const [date, time] = toField(e.occurredAt).split('T') as [string, string];
    setDone(null);
    act.setError(null);
    setDraft({ punch: e, kind: e.eventType, date, time, touched: false });
  };
  /** A guess in plain sight, to change before Add: that day, never later than now. */
  const guess = (kind: Kind): Pick<Draft, 'date' | 'time'> => {
    const usual = `${who.date}T${kind === 'end' ? '18:00' : kind === 'pause' ? '12:00' : '09:00'}`;
    const [date, time] = (usual > now ? now : usual).split('T') as [string, string];
    return { date, time };
  };
  const save = () => {
    const d = draft!;
    const occurredAt = fromField(`${d.date}T${d.time}`);
    void (d.punch
      ? run(
          () =>
            api.patch(`/punch/${d.punch!.id}`, { occurredAt }, { ifMatch: d.punch!.version ?? 0 }),
          t('Punch corrected.'),
        )
      : run(
          () => api.post('/punch-events', { employeeId: who.id, eventType: d.kind, occurredAt }),
          t('Punch added.'),
        ));
  };
  const remove = (e: PunchEvent) =>
    Alert.alert(
      t('Delete this punch?'),
      `${nameOf(e)} · ${toField(e.occurredAt).replace('T', ' ')}\n${t('It stays in the history of changes.')}`,
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Delete'),
          style: 'destructive',
          onPress: () =>
            void run(
              () => api.del(`/punch/${e.id}`, { ifMatch: e.version ?? 0 }),
              t('Punch deleted.'),
            ),
        },
      ],
    );
  const form = draft ? (
    <View style={{ gap: 10 }}>
      {draft.punch ? (
        <Txt w={700}>
          {nameOf(draft.punch)} · {seoulTime(draft.punch.occurredAt)}
        </Txt>
      ) : (
        <Chips
          items={(Object.keys(KIND) as Kind[]).map((k) => ({
            id: k,
            label: k === 'start' ? t('Start or resume') : t(KIND[k]),
            testID: `kind-${k}`,
          }))}
          on={[draft.kind]}
          onPress={(k) =>
            setDraft({
              ...draft,
              kind: k as Kind,
              ...(draft.touched ? {} : guess(k as Kind)),
            })
          }
        />
      )}
      <DateField
        label={t('Date')}
        value={draft.date}
        onChange={(date) => setDraft({ ...draft, date, touched: true })}
        testID="punch-date"
      />
      <TimeField
        label={t('Punch time')}
        value={draft.time}
        onChange={(time) => setDraft({ ...draft, time, touched: true })}
        testID="punch-time"
      />
      <ErrorNote error={act.error} />
      <Row>
        <Btn
          kind="ghost"
          label={t('Cancel')}
          style={{ flex: 1 }}
          disabled={act.busy}
          onPress={() => setDraft(null)}
        />
        <Btn
          label={draft.punch ? t('Save') : t('Add')}
          style={{ flex: 1 }}
          busy={act.busy}
          disabled={
            !draft.date ||
            !draft.time ||
            `${draft.date}T${draft.time}` > now ||
            (draft.punch !== null &&
              `${draft.date}T${draft.time}` === toField(draft.punch.occurredAt))
          }
          onPress={save}
          testID="punch-save"
        />
      </Row>
      {draft.punch?.addedByAdmin ? (
        <LinkBtn
          label={t('Delete this punch')}
          color={C.red}
          onPress={() => remove(draft.punch!)}
        />
      ) : null}
    </View>
  ) : null;
  return (
    <>
      <H2>
        {who.name} · {dayLabel(who.date)}
      </H2>
      <Muted>{t('Changes are recorded with the old and new time.')}</Muted>
      {done ? <Notice kind="ok">{done}</Notice> : null}
      <Loaded state={sheet}>
        {() => {
          if (draft) return form;
          return (
            <>
              {events.length ? (
                <List>
                  {events.map((e, i) => {
                    const day = toField(e.occurredAt).slice(0, 10);
                    const by = e.addedByAdmin
                      ? t('Added by an admin')
                      : e.source === 'admin'
                        ? t('Edited by an admin')
                        : null;
                    return (
                      <ListRow
                        key={e.id}
                        first={i === 0}
                        testID="punch-row"
                        onPress={() => leave(() => edit(e))}
                      >
                        <View style={{ flex: 1 }}>
                          <Txt w={700}>{nameOf(e)}</Txt>
                          {by ? <Muted>{by}</Muted> : null}
                        </View>
                        <Txt w={700}>
                          {day === who.date ? '' : `${dayLabel(day)} `}
                          {seoulTime(e.occurredAt)}
                        </Txt>
                        <Icon name="right" size={18} color={C.muted} />
                      </ListRow>
                    );
                  })}
                </List>
              ) : (
                <Muted>{t('No punches on this day.')}</Muted>
              )}
              <Btn
                kind="ghost"
                icon="plus"
                label={t('Add a missing punch')}
                onPress={() => {
                  setDone(null);
                  act.setError(null);
                  setDraft({ punch: null, kind: 'start', ...guess('start'), touched: false });
                }}
                testID="punch-add"
              />
            </>
          );
        }}
      </Loaded>
    </>
  );
}
