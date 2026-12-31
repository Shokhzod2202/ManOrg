import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { Image } from 'expo-image';
import {
  api,
  Btn,
  C,
  Card,
  Choice,
  ErrorNote,
  Field,
  good,
  H1,
  H2,
  LinkBtn,
  Loaded,
  Muted,
  Notice,
  Page,
  Pill,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { dayText, seoulDate, seoulDay } from '../lib/days';
import { useLit } from '../lib/lit';
import { runsIt } from '../lib/menu';
import type { PageProps } from './props';
import { submit, useWaiting, workSent } from '../lib/outbox';
import { useOrg, useSession } from '../lib/session';
import { DayNav } from '../parts/checkout/bits';
import { Chips } from '../parts/chips';
import { ConfirmSheet } from '../parts/confirm-sheet';
import { TaskFeedback } from '../parts/tasks/feedback';
import { TaskForm } from '../parts/tasks/form';
import { RepeatingTasks } from '../parts/tasks/repeating';
import { VoluntaryTask } from '../parts/tasks/voluntary';
import { TaskCamera } from '../parts/task-camera';

type Task = Schemas['Task'];
/** Done tasks come one day at a time, with the nearest days that have any. */
type TaskPage = { items: Task[]; prevDate?: string | null; nextDate?: string | null };
type Editing = { task?: Task; rule?: Schemas['RecurringTask'] };
type View_ = 'open' | 'done' | 'repeating';

/**
 * Tasks finish with a photo from the camera, taken now; the gallery is never offered and the
 * server refuses it. Without a signal the photo waits on the phone and is sent once.
 *
 * A producer also has voluntary and repeating tasks, any day's done tasks, reactions and comments,
 * as on its website.
 */
export function Tasks({ path, bottom, inTab }: PageProps) {
  const org = useOrg();
  const producer = org.organization.type === 'provider';
  const admin = org.role === 'admin';
  const asked = /\?done=([\d-]{10})/.exec(path)?.[1];
  const [view, setView] = useState<View_>(asked ? 'done' : 'open');
  const [day, setDay] = useState(asked ?? seoulDate());
  const [voluntary, setVoluntary] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<Task | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // Goes up when a repeating task is saved, so their list is read again.
  const [rules, setRules] = useState(0);
  const remove = useAction();
  const { lit, scroll, toLit } = useLit(path, 'task');
  const [adding, setAdding] = useState(false);
  const [shooting, setShooting] = useState<Task | null>(null);
  const tasks = useLoad<TaskPage>(
    view === 'repeating'
      ? null
      : view === 'open'
        ? '/tasks?status=open&type=general'
        : `/tasks?status=done&type=general&date=${producer ? day : seoulDate()}`,
  );
  const reload = tasks.reload;
  useEffect(() => workSent.on(() => void reload()), [reload]);
  return (
    <>
      <Page
        bottom={bottom}
        testID="tasks"
        scrollRef={scroll}
        refresh={<RefreshControl refreshing={false} onRefresh={() => void reload()} />}
      >
        <Row between>
          {inTab ? <H1>{t('Tasks')}</H1> : <View />}
          {runsIt(org) ? (
            <Btn small icon="plus" label={t('New task')} onPress={() => setAdding(true)} />
          ) : producer ? (
            <Btn
              small
              icon="plus"
              label={t('Add voluntary task')}
              onPress={() => setVoluntary(true)}
              testID="add-voluntary"
            />
          ) : null}
        </Row>
        {msg ? (
          <Notice kind="ok" testID="done">
            {msg}
          </Notice>
        ) : null}
        <Choice
          label={t('Tasks')}
          value={view}
          onChange={setView}
          options={[
            { id: 'open', label: producer ? t('Open') : t('To do') },
            { id: 'done', label: producer ? t('Done') : t('Done today') },
            ...(producer && admin ? [{ id: 'repeating' as const, label: t('Repeating') }] : []),
          ]}
        />
        {producer && view === 'done' ? (
          <DayNav
            day={day}
            onDay={setDay}
            near={{ prev: tasks.data?.prevDate, next: tasks.data?.nextDate }}
          />
        ) : null}
        {view === 'repeating' ? (
          <RepeatingTasks key={rules} onEdit={(rule) => setEditing({ rule })} />
        ) : (
          <Loaded
            state={tasks}
            isEmpty={(d) => !d.items.length}
            empty={
              view === 'open'
                ? t('Nothing to do right now.')
                : day === seoulDate()
                  ? t('Nothing finished yet today.')
                  : t('Nothing was finished on this day.')
            }
          >
            {(d) => (
              <>
                {d.items.map((task) => (
                  <View key={task.id} ref={task.id === lit ? toLit : undefined}>
                    <TaskCard
                      task={task}
                      lit={task.id === lit}
                      producer={producer}
                      onShoot={() => setShooting(task)}
                      onEdit={
                        producer && admin && task.status === 'open' && !task.voluntary
                          ? () => setEditing({ task })
                          : undefined
                      }
                      onRemove={() => setRemoving(task)}
                    />
                  </View>
                ))}
              </>
            )}
          </Loaded>
        )}
      </Page>
      <NewTask
        open={adding && !producer}
        onClose={() => setAdding(false)}
        onDone={() => {
          setAdding(false);
          setView('open');
          void reload();
        }}
      />
      <Sheet
        open={(adding && producer) || editing !== null}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
        testID="task-sheet"
      >
        {(adding && producer) || editing ? (
          <TaskForm
            from={editing ?? undefined}
            onClose={() => {
              setAdding(false);
              setEditing(null);
            }}
            onDone={(text, repeats) => {
              setAdding(false);
              setEditing(null);
              setMsg(text);
              setView(repeats ? 'repeating' : 'open');
              setRules((n) => n + 1);
              void reload();
            }}
          />
        ) : null}
      </Sheet>
      <Sheet open={voluntary} onClose={() => setVoluntary(false)} testID="voluntary">
        {voluntary ? (
          <VoluntaryTask
            onClose={() => setVoluntary(false)}
            onMade={(task) => {
              setVoluntary(false);
              setView('open');
              setShooting(task);
              void reload();
            }}
          />
        ) : null}
      </Sheet>
      <ConfirmSheet
        open={removing !== null}
        danger
        title={t('Remove “{title}”?', { title: removing?.title ?? '' })}
        text={t('It has no photo yet, so it was not logged.')}
        ok={t('Remove')}
        busy={remove.busy}
        error={remove.error}
        onConfirm={() =>
          void remove.run(async () => {
            if (!removing) return;
            await api.del(`/tasks/${removing.id}`, { ifMatch: removing.version });
            good();
            setRemoving(null);
            await reload();
          })
        }
        onCancel={() => setRemoving(null)}
      />
      <TaskCamera
        title={shooting?.title ?? null}
        onClose={() => setShooting(null)}
        onPhoto={async (file) => {
          if (!shooting) return null;
          const r = await submit({
            kind: 'task-photo',
            org: org.organization.id,
            taskId: shooting.id,
            title: shooting.title,
            file,
          });
          if (r.kind === 'refused') return r.error;
          good();
          setShooting(null);
          if (r.kind === 'done') setMsg(`${t('Done')}: ${shooting.title}`);
          return null;
        }}
      />
    </>
  );
}

function TaskCard({
  task,
  lit,
  producer,
  onShoot,
  onEdit,
  onRemove,
}: {
  task: Task;
  /** A message or a link opened the page for this one. */
  lit: boolean;
  producer: boolean;
  onShoot: () => void;
  onEdit?: () => void;
  /** Takes back one's own voluntary task that has no photo yet. */
  onRemove: () => void;
}) {
  const { me } = useSession();
  const waiting = useWaiting().some(
    (j) => j.body.kind === 'task-photo' && j.body.taskId === task.id,
  );
  const today = seoulDate();
  const late = task.status === 'open' && !!task.dueDate && task.dueDate < today;
  const mine = task.forAll || task.assignees.some((p) => p.id === me?.id);
  const due = task.dueDate?.slice(0, 10);
  const who = task.forAll
    ? t('For everyone')
    : task.assignees.length
      ? t('For {names}', { names: task.assignees.map((p) => p.name).join(', ') })
      : t('For the admins');
  return (
    <Card testID="task" style={lit ? { borderWidth: 2, borderColor: C.main } : undefined}>
      <Txt w={700} size={16}>
        {task.title}
      </Txt>
      <Row gap={6} wrap>
        {task.status === 'done' ? (
          <Pill kind="ok" label={t('Done')} />
        ) : due ? (
          <Pill
            kind={late ? 'bad' : due === today ? 'warn' : 'grey'}
            label={
              late
                ? t('Not done · was due {dueDate}', { dueDate: dayText(due) })
                : due === today
                  ? t('Due today')
                  : t('Due {dueDate}', { dueDate: dayText(due) })
            }
          />
        ) : null}
        {task.recurringTaskId ? <Pill label={t('Repeats')} /> : null}
        {task.voluntary ? <Pill label={t('Voluntary')} /> : null}
      </Row>
      {task.description ? <Txt size={14}>{task.description}</Txt> : null}
      <Muted>
        {who}
        {task.createdBy ? ` ${t('· from {name}', { name: task.createdBy.name })}` : ''}
      </Muted>
      {task.completedBy ? (
        <Txt size={14}>
          {t('Done by')} {task.completedBy.name}
          {task.completedAt ? ` · ${dayText(seoulDay(task.completedAt))}` : ''}
        </Txt>
      ) : null}
      {task.photos.map((p) => (
        <Image
          key={p.id}
          source={{ uri: p.url, cacheKey: p.id }}
          accessibilityLabel={t('Photo for {title}', { title: task.title })}
          style={{
            width: '100%',
            aspectRatio: 1.33,
            borderRadius: 16,
            backgroundColor: C.greySoft,
          }}
          contentFit="cover"
        />
      ))}
      {waiting ? (
        <Notice testID="photo-waiting">
          {t('Your photo waits on this phone and is sent when the signal is back.')}
        </Notice>
      ) : task.status === 'open' && mine ? (
        <>
          <Btn
            icon="camera"
            label={t('Take photo and finish')}
            testID="take-photo"
            onPress={onShoot}
          />
          <Muted>{t('Use the camera now. Pictures from the gallery are not accepted.')}</Muted>
          {task.voluntary && task.createdBy?.id === me?.id ? (
            <LinkBtn
              color={C.red}
              label={t('Remove')}
              onPress={onRemove}
              testID="remove-voluntary"
            />
          ) : null}
        </>
      ) : null}
      {onEdit ? (
        <Btn small kind="ghost" label={t('Edit')} onPress={onEdit} testID="edit-task" />
      ) : null}
      {producer && task.status === 'done' ? <TaskFeedback task={task} /> : null}
    </Card>
  );
}

type Member = Schemas['Member'];
const DAYS = [0, 1, 2, 3];

function NewTask({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const members = useLoad<{ items: Member[] }>(open ? '/members?limit=100' : null);
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [inDays, setInDays] = useState(0);
  const [chosen, setChosen] = useState<string[]>([]);
  const act = useAction();
  const people = (members.data?.items ?? []).filter(
    (m) => m.status === 'active' && m.role === 'employee',
  );
  const give = useCallback(
    () =>
      act.run(async () => {
        await api.post('/tasks', {
          title: title.trim(),
          description: details.trim() || undefined,
          dueDate: seoulDate(inDays),
          ...(chosen.length ? { assigneeIds: chosen } : { forAll: true }),
        });
        setTitle('');
        setDetails('');
        setChosen([]);
        setInDays(0);
        onDone();
      }),
    [act, title, details, inDays, chosen, onDone],
  );
  const dayLabel = (n: number) =>
    n === 0 ? t('Today') : n === 1 ? t('Tomorrow') : dayText(seoulDate(n));
  return (
    <Sheet open={open} onClose={onClose} testID="new-task">
      <H2>{t('New task')}</H2>
      <Field
        label={t('What needs doing')}
        value={title}
        onChangeText={setTitle}
        maxLength={200}
        error={act.fields.title?.[0]}
      />
      <Field
        label={t('Details (optional)')}
        value={details}
        onChangeText={setDetails}
        multiline
        placeholder={t('e.g. follow the manual Chiller cleaning')}
      />
      <View style={{ gap: 6 }}>
        <Txt w={600} size={14}>
          {t('Due')}
        </Txt>
        <Chips
          items={DAYS.map((n) => ({ id: String(n), label: dayLabel(n) }))}
          on={[String(inDays)]}
          onPress={(id) => setInDays(Number(id))}
        />
      </View>
      <View style={{ gap: 6 }}>
        <Txt w={600} size={14}>
          {t('For')}
        </Txt>
        <Chips
          items={[
            { id: '', label: t('Everyone') },
            ...people.map((m) => ({ id: m.user.id, label: m.user.name })),
          ]}
          on={chosen.length ? chosen : ['']}
          onPress={(id) =>
            setChosen((c) => (!id ? [] : c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))
          }
        />
      </View>
      <ErrorNote error={act.error ?? members.error} />
      <Btn
        label={t('Give task')}
        busy={act.busy}
        disabled={!title.trim()}
        onPress={() => void give()}
      />
      <Btn kind="ghost" label={t('Close')} onPress={onClose} />
    </Sheet>
  );
}
