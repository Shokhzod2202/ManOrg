'use client';
import { type FormEvent, useRef, useState } from 'react';
import { Icon } from '../../../components/icons';
import { ErrorNote, FieldError, Loaded, PageHead } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { seoulDate, shortDate } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';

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

function forText(t: Task): string {
  if (t.forAll) return 'For everyone';
  if (t.assignees.length) return `For ${t.assignees.map((p) => p.name).join(', ')}`;
  return 'For the admins';
}

function TaskCard({ t, meId, onDone }: { t: Task; meId: string | undefined; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [token, setToken] = useState<string | null>(null);
  const act = useAction();
  const mine = t.forAll || t.assignees.some((p) => p.id === meId);
  const today = seoulDate();
  const late = t.status === 'open' && !!t.dueDate && t.dueDate < today;

  async function openCamera() {
    const r = await act.run(() => post<{ captureToken: string }>(`/tasks/${t.id}/capture-token`));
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
    const r = await act.run(() => post(`/tasks/${t.id}/complete`, form));
    setToken(null);
    if (r !== undefined) onDone();
  }

  return (
    <section className="card stack" data-testid="task">
      <div className="row between">
        <b>{t.title}</b>
        {t.status === 'done' ? (
          <span className="pill ok">Done</span>
        ) : t.dueDate ? (
          <span className={`pill ${late ? 'bad' : t.dueDate === today ? 'warn' : ''}`}>
            {late
              ? `Not done · was due ${shortDate(t.dueDate)}`
              : t.dueDate === today
                ? 'Due today'
                : `Due ${shortDate(t.dueDate)}`}
          </span>
        ) : null}
      </div>
      {t.description ? <span className="small">{t.description}</span> : null}
      <span className="muted small">
        {forText(t)}
        {t.createdBy ? ` · from ${t.createdBy.name}` : ''}
      </span>
      {t.completedBy ? (
        <span className="small">
          Done by <b>{t.completedBy.name}</b>
          {t.completedAt ? ` · ${shortDate(t.completedAt.slice(0, 10))}` : ''}
        </span>
      ) : null}
      {t.photos.map((p) => (
        <img
          key={p.id}
          src={p.url}
          alt={`Photo for ${t.title}`}
          style={{ width: '100%', maxWidth: 360, borderRadius: 16 }}
        />
      ))}
      <ErrorNote error={act.error} />
      {t.status === 'open' && mine ? (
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
            <Icon name="scan" /> {act.busy ? 'Uploading…' : 'Take photo and finish'}
          </button>
          <span className="muted small">
            Use the camera now. Pictures from the gallery are not accepted.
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
        What needs doing
        <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
        <FieldError fields={act.fields} name="title" />
      </label>
      <label>
        Details (optional)
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. follow the manual Chiller cleaning"
        />
      </label>
      <label>
        Due
        <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
      </label>
      <fieldset className="seg-field">
        <legend>For</legend>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`chip-btn${forAll ? ' on' : ''}`}
            aria-pressed={forAll}
            onClick={() => setForAll(true)}
          >
            Everyone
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
      <button disabled={act.busy || (!forAll && !chosen.length)}>Give task</button>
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
        title="Tasks"
        sub={admin ? 'Give work to your team; they finish it with a photo.' : 'Your work today.'}
        actions={
          admin ? (
            <button onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'New task'}</button>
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
            ['open', 'To do'],
            ['done', 'Done today'],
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
        empty={view === 'open' ? 'Nothing to do right now.' : 'Nothing finished yet today.'}
      >
        {(d) => (
          <div className="stack">
            {d.items.map((t) => (
              <TaskCard key={t.id} t={t} meId={me?.id} onDone={() => void tasks.reload()} />
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}
