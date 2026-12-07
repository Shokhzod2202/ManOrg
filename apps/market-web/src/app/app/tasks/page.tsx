'use client';
import { type FormEvent, useRef, useState } from 'react';
import { Icon } from '../../../components/icons';
import { ErrorNote, FieldError, Loaded, PageHead } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { seoulDate, shortDate } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

/**
 * Tasks (store plan, approved 2026-12-06): the Bakery app's tasks, in the store app. Admins give
 * a task to some people or everyone with a due day; the person finishes it with a camera photo.
 * The server only accepts a photo taken right after it hands out a capture token (no gallery).
 */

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
  assignees: Person[];
  createdBy: Person | null;
  completedAt: string | null;
  completedBy: Person | null;
  photos: { id: string; url: string; takenAt: string }[];
  version: number;
}
interface Member {
  status: string;
  role: 'admin' | 'employee';
  user: Person;
}

function forText(task: Task): string {
  if (task.forAll) return t('For everyone');
  if (task.assignees.length)
    return t('For {names}', { names: task.assignees.map((p) => p.name).join(', ') });
  return t('For the admins');
}

function TaskCard({
  task,
  meId,
  onDone,
}: {
  task: Task;
  meId: string | undefined;
  onDone: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [token, setToken] = useState<string | null>(null);
  const act = useAction();
  const mine = task.forAll || task.assignees.some((p) => p.id === meId);
  const today = seoulDate();
  const late = task.status === 'open' && !!task.dueDate && task.dueDate < today;

  async function openCamera() {
    const r = await act.run(() =>
      post<{ captureToken: string }>(`/tasks/${task.id}/capture-token`),
    );
    if (r) {
      setToken(r.captureToken);
      input.current?.click();
    }
  }
  async function upload(file: File) {
    if (!token) return;
    const form = new FormData();
    form.set('captureToken', token);
    form.set('photo', file);
    const r = await act.run(() => post(`/tasks/${task.id}/complete`, form));
    setToken(null);
    if (r !== undefined) onDone();
  }

  return (
    <section className="card stack" data-testid="task">
      <div className="row between">
        <b>{task.title}</b>
        {task.status === 'done' ? (
          <span className="pill ok">{t('Done')}</span>
        ) : task.dueDate ? (
          <span className={`pill ${late ? 'bad' : task.dueDate === today ? 'warn' : ''}`}>
            {late
              ? t('Not done · was due {dueDate}', { dueDate: shortDate(task.dueDate) })
              : task.dueDate === today
                ? t('Due today')
                : t('Due {dueDate}', { dueDate: shortDate(task.dueDate) })}
          </span>
        ) : null}
      </div>
      {task.description ? <span className="small">{task.description}</span> : null}
      <span className="muted small">
        {forText(task)}
        {task.createdBy ? ' ' + t('· from {name}', { name: task.createdBy.name }) : ''}
      </span>
      {task.completedBy ? (
        <span className="small">
          {t('Done by')} <b>{task.completedBy.name}</b>
          {task.completedAt
            ? ' ' + t('· {n}', { n: shortDate(task.completedAt.slice(0, 10)) })
            : ''}
        </span>
      ) : null}
      {task.photos.map((p) => (
        <img
          key={p.id}
          src={p.url}
          alt={t('Photo for {title}', { title: task.title })}
          style={{ width: '100%', maxWidth: 360, borderRadius: 16 }}
        />
      ))}
      <ErrorNote error={act.error} />
      {task.status === 'open' && mine ? (
        <>
          <input
            ref={input}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = '';
            }}
          />
          <button disabled={act.busy} onClick={() => void openCamera()}>
            <Icon name="scan" /> {act.busy ? t('Uploading…') : t('Take photo and finish')}
          </button>
          <span className="muted small">
            {t('Use the camera now. Pictures from the gallery are not accepted.')}
          </span>
        </>
      ) : null}
    </section>
  );
}

function NewTask({ onDone }: { onDone: () => void }) {
  const members = useLoad(() => get<{ items: Member[] }>('/members?limit=100'));
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState(seoulDate());
  const [forAll, setForAll] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const act = useAction();
  const people = (members.data?.items ?? []).filter(
    (m) => m.status === 'active' && m.role === 'employee',
  );
  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      post('/tasks', {
        title,
        description: description.trim() || undefined,
        dueDate,
        ...(forAll ? { forAll: true } : { assigneeIds: chosen }),
      }),
    );
    if (r !== undefined) onDone();
  }
  return (
    <form className="card form" onSubmit={(e) => void submit(e)} data-testid="new-task">
      <label>
        {t('What needs doing')}
        <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
        <FieldError fields={act.fields} name="title" />
      </label>
      <label>
        {t('Details (optional)')}
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t('e.g. follow the manual Chiller cleaning')}
        />
      </label>
      <label>
        {t('Due')}
        <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
      </label>
      <fieldset className="seg-field">
        <legend>{t('For')}</legend>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`chip-btn${forAll ? ' on' : ''}`}
            aria-pressed={forAll}
            onClick={() => setForAll(true)}
          >
            {t('Everyone')}
          </button>
          {people.map((m) => {
            const on = !forAll && chosen.includes(m.user.id);
            return (
              <button
                key={m.user.id}
                type="button"
                className={`chip-btn${on ? ' on' : ''}`}
                aria-pressed={on}
                onClick={() => {
                  setForAll(false);
                  setChosen(
                    on
                      ? chosen.filter((x) => x !== m.user.id)
                      : [...(forAll ? [] : chosen), m.user.id],
                  );
                }}
              >
                {m.user.name}
              </button>
            );
          })}
        </div>
        <FieldError fields={act.fields} name="assigneeIds" />
      </fieldset>
      <ErrorNote error={act.error} />
      <button disabled={act.busy || (!forAll && !chosen.length)}>{t('Give task')}</button>
    </form>
  );
}

export default function Tasks() {
  const { me, org } = useSession();
  const admin = org?.role === 'admin';
  const [view, setView] = useState<'open' | 'done'>('open');
  const [adding, setAdding] = useState(false);
  const today = seoulDate();
  const tasks = useLoad(
    () =>
      get<{ items: Task[] }>(
        view === 'open'
          ? '/tasks?status=open&type=general'
          : `/tasks?status=done&type=general&date=${today}`,
      ),
    [view],
  );
  return (
    <div className="stack">
      <PageHead
        title={t('Tasks')}
        sub={
          admin ? t('Give work to your team; they finish it with a photo.') : t('Your work today.')
        }
        actions={
          admin ? (
            <button onClick={() => setAdding(!adding)}>
              {adding ? t('Close') : t('New task')}
            </button>
          ) : null
        }
      />
      {adding ? (
        <NewTask
          onDone={() => {
            setAdding(false);
            setView('open');
            void tasks.reload();
          }}
        />
      ) : null}
      <div className="seg" role="tablist">
        {(
          [
            ['open', t('To do')],
            ['done', t('Done today')],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            role="tab"
            type="button"
            aria-selected={view === v}
            className={view === v ? 'on' : ''}
            onClick={() => setView(v)}
          >
            {label}
          </button>
        ))}
      </div>
      <Loaded
        state={tasks}
        isEmpty={(d) => !d.items.length}
        empty={view === 'open' ? t('Nothing to do right now.') : t('Nothing finished yet today.')}
      >
        {(d) => (
          <div className="stack">
            {d.items.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                meId={me?.id}
                onDone={() => void tasks.reload()}
              />
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}
