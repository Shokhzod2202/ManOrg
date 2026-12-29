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
import { dayText, seoulDate, seoulDay } from '../lib/days';
import { runsIt } from '../lib/menu';
import type { PageProps } from './props';
import { useOpen } from '../lib/open';
import { submit, useWaiting, workSent } from '../lib/outbox';
import { useOrg, useSession } from '../lib/session';
import { Chips } from '../parts/chips';
import { TaskCamera } from '../parts/task-camera';

interface Person {
  id: string;
  name: string;
}
interface Task {
  id: string;
  title: string;
  description: string | null;
  status: 'open' | 'done';
  dueDate: string | null;
  forAll: boolean;
  voluntary?: boolean;
  assignees: Person[];
  createdBy: Person | null;
  completedAt: string | null;
  completedBy: Person | null;
  photos: { id: string; url: string }[];
  comments?: unknown[];
}
type View_ = 'open' | 'done';

/**
 * Tasks finish with a photo from the camera, taken now; the gallery is never offered and the
 * server refuses it. Without a signal the photo waits on the phone and is sent once.
 */
export function Tasks({ bottom, inTab }: PageProps) {
  const org = useOrg();
  const open = useOpen();
  const [view, setView] = useState<View_>('open');
  const [adding, setAdding] = useState(false);
  const [shooting, setShooting] = useState<Task | null>(null);
  const tasks = useLoad<{ items: Task[] }>(
    view === 'open'
      ? '/tasks?status=open&type=general'
      : `/tasks?status=done&type=general&date=${seoulDate()}`,
  );
  const reload = tasks.reload;
  useEffect(() => workSent.on(() => void reload()), [reload]);
  const producer = org.organization.type === 'provider';
  return (
    <>
      <Page
        bottom={bottom}
        testID="tasks"
        refresh={<RefreshControl refreshing={false} onRefresh={() => void reload()} />}
      >
        <Row between>
          {inTab ? <H1>{t('Tasks')}</H1> : <View />}
          {runsIt(org) ? (
            <Btn small icon="plus" label={t('New task')} onPress={() => setAdding(true)} />
          ) : null}
        </Row>
        <Choice
          label={t('Tasks')}
          value={view}
          onChange={setView}
          options={[
            { id: 'open', label: t('To do') },
            { id: 'done', label: t('Done today') },
          ]}
        />
        <Loaded
          state={tasks}
          isEmpty={(d) => !d.items.length}
          empty={view === 'open' ? t('Nothing to do right now.') : t('Nothing finished yet today.')}
        >
          {(d) => (
            <>
              {d.items.map((task) => (
                <TaskCard key={task.id} task={task} onShoot={() => setShooting(task)} />
              ))}
            </>
          )}
        </Loaded>
        {producer ? (
          <LinkBtn
            label={t('Reactions, comments and repeating tasks')}
            onPress={() => open('/app/tasks?all=1')}
          />
        ) : null}
      </Page>
      <NewTask
        open={adding}
        onClose={() => setAdding(false)}
        onDone={() => {
          setAdding(false);
          setView('open');
          void reload();
        }}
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
          return null;
        }}
      />
    </>
  );
}

function TaskCard({ task, onShoot }: { task: Task; onShoot: () => void }) {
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
    <Card testID="task">
      <Txt w={700} size={16}>
        {task.title}
      </Txt>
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
        </>
      ) : null}
    </Card>
  );
}

interface Member {
  status: string;
  role: 'admin' | 'employee';
  user: Person;
}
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
