'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Empty, ErrorBox, Icon, Loading, PageHead } from '../../../components/ui';
import { confirmAction } from '../../../components/confirm';
import {
  api,
  type ApiError,
  del,
  formatDate,
  formatTime,
  patch,
  post,
  type Schemas,
  today,
} from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { useApi } from '../../../lib/use-api';
import { t } from '../../../lib/i18n';
import { toast } from '../../../lib/toast';
import { Select } from '../../../components/select';

type Task = Schemas['Task'];
type Member = Schemas['Member'];
type IngOrder = Schemas['IngredientOrder'];
type Rule = Schemas['RecurringTask'];
/** Decided 2026-12-02: done tasks come one day at a time, with the nearest days that have any. */
type TaskPage = {
  items: Task[];
  date?: string;
  prevDate?: string | null;
  nextDate?: string | null;
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Every Mon, Wed" and the like. */
function repeatText(r: Pick<Rule, 'frequency' | 'weekdays' | 'dayOfMonth'>): string {
  if (r.frequency === 'daily') return t('Every day');
  if (r.frequency === 'weekly')
    return t('Every {days}', { days: r.weekdays.map((d) => t(WEEKDAYS[d]!)).join(', ') });
  return r.dayOfMonth === 31
    ? t('Every month on the last day')
    : t('Every month on day {day}', { day: r.dayOfMonth ?? 1 });
}

export default function TasksPage() {
  // Decided 2026-11-29: admins of any organization, contractors too.
  const { admin } = useSession();
  const [status, setStatus] = useState<'open' | 'done' | 'repeating'>('open');
  const [day, setDay] = useState(() => today());
  const { data, error, loading, reload } = useApi<TaskPage>(
    status === 'done' ? `/tasks?status=done&date=${day}` : '/tasks?status=open',
    60_000,
  );
  const [rulesVersion, setRulesVersion] = useState(0);

  return (
    <div className="page">
      <PageHead title={t('Tasks')}>
        <div className="tabs" role="tablist">
          <button
            role="tab"
            aria-selected={status === 'open'}
            className={status === 'open' ? 'on' : ''}
            onClick={() => setStatus('open')}
          >
            {t('Open')}
          </button>
          <button
            role="tab"
            aria-selected={status === 'done'}
            className={status === 'done' ? 'on' : ''}
            onClick={() => setStatus('done')}
          >
            {t('Done')}
          </button>
          {admin ? (
            <button
              role="tab"
              aria-selected={status === 'repeating'}
              className={status === 'repeating' ? 'on' : ''}
              onClick={() => setStatus('repeating')}
            >
              {t('Repeating')}
            </button>
          ) : null}
        </div>
      </PageHead>
      {admin ? (
        <TaskForm
          onDone={() => {
            reload();
            setRulesVersion((v) => v + 1);
          }}
        />
      ) : (
        <VoluntaryTask
          onLogged={() => {
            setStatus('done');
            setDay(today());
            reload();
          }}
          onLeftOpen={reload}
        />
      )}
      {status === 'done' ? (
        <DayNav day={day} page={data?.date === day ? data : null} onDay={setDay} />
      ) : null}
      {status === 'repeating' ? (
        <RepeatingTasks key={rulesVersion} />
      ) : (
        <TaskList
          status={status}
          data={status === 'done' && data?.date !== day ? null : data}
          error={error}
          loading={loading}
          reload={reload}
          admin={admin}
        />
      )}
    </div>
  );
}

function TaskList({
  status,
  data,
  error,
  loading,
  reload,
  admin,
}: {
  status: 'open' | 'done';
  data: TaskPage | null | undefined;
  error: ApiError | null;
  loading: boolean;
  reload: () => void;
  admin: boolean;
}) {
  // Decided 2026-11-30: a pinned task on Output opens here, at that task.
  useEffect(() => {
    const hash = window.location.hash;
    if (!data || !hash.startsWith('#task-')) return;
    const el = document.getElementById(hash.slice(1));
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('lit');
    const off = setTimeout(() => el.classList.remove('lit'), 2500);
    return () => clearTimeout(off);
  }, [data]);
  return (
    <>
      <IngredientOrders admin={admin} />
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error} onRetry={reload} />
      {data && !data.items.length ? (
        <Empty>
          {status === 'open'
            ? t('No open tasks.')
            : data.prevDate || data.nextDate
              ? t('Nothing was finished on this day. Use ‹ › to go to a day with done tasks.')
              : t('No finished tasks yet.')}
        </Empty>
      ) : null}
      {data?.items.map((t) => (
        <TaskCard key={t.id} task={t} onDone={reload} admin={admin} />
      ))}
    </>
  );
}

/** Phase 3: rules that make a task on each due day; pause, resume or end them. */
function RepeatingTasks() {
  const { data, error, loading, reload } = useApi<{ items: Rule[] }>('/recurring-tasks');
  const [err, setErr] = useState<ApiError | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  async function change(r: Rule, body: Partial<Pick<Rule, 'active' | 'endDate'>>) {
    setErr(null);
    try {
      await patch(`/recurring-tasks/${r.id}`, body, { ifMatch: r.version });
      reload();
    } catch (e) {
      setErr(e as ApiError);
    }
  }

  return (
    <>
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error ?? err} onRetry={reload} />
      {data && !data.items.length ? (
        <Empty>
          {t(
            'No repeating tasks. Choose “Repeat” on a new task to make one every day, week or month.',
          )}
        </Empty>
      ) : null}
      {data?.items.map((r) => {
        const ended = r.endDate !== null && r.endDate < today();
        return (
          <section key={r.id} className="card">
            <div className="row between wrap">
              <h2>{r.title}</h2>
              <span className={r.active && !ended ? 'pill ok' : 'pill'}>
                {ended ? t('Ended') : r.active ? t('On') : t('Paused')}
              </span>
            </div>
            <span className="muted small">
              {repeatText(r)} ·{' '}
              {r.forAll
                ? t('for everyone')
                : t('for {name}', {
                    name: r.assignees.map((p) => p.name).join(', ') || t('nobody'),
                  })}{' '}
              · {t('from {date}', { date: formatDate(r.startDate) })}
              {r.endDate ? ` ${t('to {date}', { date: formatDate(r.endDate) })}` : ''}
              {r.lastMade
                ? ` · ${t('last made {date}', { date: formatDate(r.lastMade.date) })} (${r.lastMade.status === 'done' ? t('done') : t('open')})`
                : ''}
            </span>
            {editing === r.id ? (
              <TaskForm
                key={r.version}
                rule={r}
                onDone={() => {
                  setEditing(null);
                  reload();
                }}
                onCancel={() => setEditing(null)}
              />
            ) : null}
            {ended || editing === r.id ? null : (
              <div className="row wrap">
                <button className="btn ghost" onClick={() => setEditing(r.id)}>
                  {t('Edit')}
                </button>
                <button className="btn ghost" onClick={() => void change(r, { active: !r.active })}>
                  {r.active ? t('Pause') : t('Resume')}
                </button>
                <button className="btn ghost" onClick={() => void change(r, { endDate: today() })}>
                  {t('End after today')}
                </button>
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

/** TSK-2: done needs a photo taken now with the camera; the server refuses gallery pictures. */
function TaskCard({ task, onDone, admin }: { task: Task; onDone: () => void; admin: boolean }) {
  const { me } = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [editing, setEditing] = useState(false);
  // Theirs, shared with them, or for everyone (decided 2026-11-24).
  const mine = task.forAll || task.assignees.some((p) => p.id === me?.id);
  // Decided 2026-12-02: one's own voluntary task can be taken back until its photo.
  const takeBack = task.voluntary && task.status === 'open' && task.createdBy?.id === me?.id;

  async function remove() {
    const ok = await confirmAction(t('Remove “{title}”?', { title: task.title }), {
      detail: t('It has no photo yet, so it was not logged.'),
      confirmLabel: t('Remove'),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await del(`/tasks/${task.id}`, { ifMatch: task.version });
      toast.ok(t('Removed'), task.title);
      onDone();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  async function openCamera() {
    setErr(null);
    try {
      const t = await post<Schemas['CaptureToken']>(`/tasks/${task.id}/capture-token`);
      setToken(t.captureToken);
      input.current?.click();
    } catch (e) {
      setErr(e as ApiError);
    }
  }

  async function upload(file: File) {
    if (!token) return;
    setBusy(true);
    setErr(null);
    try {
      const form = new FormData();
      form.append('captureToken', token);
      form.append('photo', file);
      await api('POST', `/tasks/${task.id}/complete`, { form });
      onDone();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
      setToken(null);
    }
  }

  const overdue = task.status !== 'done' && !!task.dueDate && task.dueDate < today();
  return (
    <section
      className={overdue ? 'card task-overdue' : 'card'}
      id={`task-${task.id}`}
      data-testid="task-card"
    >
      <div className="row between wrap">
        <h2>
          {task.title}
          {task.recurringTaskId ? (
            <span className="pill" style={{ marginLeft: 8, verticalAlign: 'middle' }}>
              {t('Repeats')}
            </span>
          ) : null}
          {task.voluntary ? (
            <span className="pill blue" style={{ marginLeft: 8, verticalAlign: 'middle' }}>
              {t('Voluntary')}
            </span>
          ) : null}
        </h2>
        {task.status === 'done' ? (
          <span className="pill ok">
            <Icon name="check" size={14} /> {t('Done')}
          </span>
        ) : task.dueDate ? (
          // Decided 2026-11-30: not done by its day: flagged red (and the admins are told).
          <span className={overdue ? 'pill bad' : task.dueDate === today() ? 'pill warn' : 'pill'}>
            {overdue
              ? t('Not done · was due {date}', { date: formatDate(task.dueDate) })
              : task.dueDate === today()
                ? t('Due today')
                : t('Due {date}', { date: formatDate(task.dueDate) })}
          </span>
        ) : null}
      </div>
      {editing ? (
        <TaskForm
          task={task}
          onDone={() => {
            setEditing(false);
            onDone();
          }}
          onCancel={() => setEditing(false)}
        />
      ) : null}
      {task.description ? <p style={{ margin: 0 }}>{task.description}</p> : null}
      <span className="muted small">
        {forText(task)}
        {task.createdBy ? ` · ${t('from {name}', { name: task.createdBy.name })}` : ''}
        {task.completedAt
          ? ` · ${t('done {date} {time} by {name}', { date: formatDate(task.completedAt.slice(0, 10)), time: formatTime(task.completedAt), name: task.completedBy?.name ?? '' })}`
          : ''}
      </span>
      {admin && task.status === 'open' && task.type === 'general' && !task.voluntary && !editing ? (
        <button
          className="btn ghost"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => setEditing(true)}
        >
          {t('Edit')}
        </button>
      ) : null}
      {task.photos.map((p) => (
        <img
          key={p.id}
          className="photo"
          src={p.url}
          alt={t('Photo for {title}, taken {time}', {
            title: task.title,
            time: formatTime(p.takenAt),
          })}
        />
      ))}
      <ErrorBox error={err} />
      {task.status === 'open' && task.type === 'general' && mine ? (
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
          <button className="btn big" disabled={busy} onClick={openCamera}>
            <Icon name="camera" /> {busy ? t('Uploading…') : t('Take photo and finish')}
          </button>
          <span className="muted small center">
            {t('Use the camera now. Pictures from the gallery are not accepted.')}
          </span>
          {takeBack ? (
            <button className="btn ghost" disabled={busy} onClick={() => void remove()}>
              {t('Remove')}
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/**
 * Decided 2026-12-02: ‹ and › go to the nearest earlier or later day with done tasks; the date
 * box goes to any day.
 */
function DayNav({
  day,
  page,
  onDay,
}: {
  day: string;
  page: TaskPage | null;
  onDay: (day: string) => void;
}) {
  const now = today();
  return (
    <section className="card day-nav" data-testid="done-day">
      <div className="row nowrap between">
        <button
          className="btn ghost"
          disabled={!page?.prevDate}
          onClick={() => page?.prevDate && onDay(page.prevDate)}
          aria-label={t('Earlier day with done tasks')}
        >
          ‹
        </button>
        <span className="day-nav-mid">
          <b>{day === now ? t('Today') : formatDate(day)}</b>
          <input
            className="input"
            type="date"
            value={day}
            max={now}
            onChange={(e) => e.target.value && onDay(e.target.value)}
            aria-label={t('Day')}
          />
        </span>
        <button
          className="btn ghost"
          disabled={!page?.nextDate}
          onClick={() => page?.nextDate && onDay(page.nextDate)}
          aria-label={t('Later day with done tasks')}
        >
          ›
        </button>
      </div>
      <span className="muted small center">
        {page ? t('{n} done this day', { n: page.items.length }) : t('Loading…')}
        {day !== now ? (
          <>
            {' · '}
            <button type="button" className="link-btn" onClick={() => onDay(now)}>
              {t('Back to today')}
            </button>
          </>
        ) : null}
      </span>
    </section>
  );
}

/**
 * Decided 2026-12-02: any employee logs work they did on their own. They say what they did, take
 * the photo with the camera (CLAUDE.md rule 5) and it is done; the admins are told. If the camera
 * is closed without a picture, the task waits (here and under Open) for its photo or removal.
 */
function VoluntaryTask({ onLogged, onLeftOpen }: { onLogged: () => void; onLeftOpen: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [made, setMade] = useState<Task | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);

  function reset() {
    setTitle('');
    setDetails('');
    setMade(null);
    setToken(null);
    setErr(null);
    setOpen(false);
  }

  async function camera(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const task =
        made ??
        (await post<Task>('/tasks/voluntary', {
          title: title.trim(),
          description: details.trim() || undefined,
        }));
      if (!made) {
        setMade(task);
        onLeftOpen();
      }
      const tk = await post<Schemas['CaptureToken']>(`/tasks/${task.id}/capture-token`);
      setToken(tk.captureToken);
      input.current?.click();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    if (!made || !token) return;
    setBusy(true);
    setErr(null);
    try {
      const form = new FormData();
      form.append('captureToken', token);
      form.append('photo', file);
      await api('POST', `/tasks/${made.id}/complete`, { form });
      toast.ok(t('Logged with a photo'), made.title);
      reset();
      onLogged();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
      setToken(null);
    }
  }

  async function cancel() {
    if (!made) return reset();
    setBusy(true);
    try {
      await del(`/tasks/${made.id}`, { ifMatch: made.version });
      reset();
      onLeftOpen();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <button
        className="btn big"
        onClick={() => setOpen(true)}
        data-testid="add-voluntary"
        style={{ alignSelf: 'stretch' }}
      >
        + {t('Add voluntary task')}
      </button>
    );
  return (
    <form className="card" onSubmit={(e) => void camera(e)} data-testid="voluntary-form">
      <h2>{t('Add voluntary task')}</h2>
      <span className="muted small">
        {t('Did something nobody asked for? Log it with a photo; your admin sees it.')}
      </span>
      <label className="field">
        {t('What did you do?')}
        <input
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          required
          disabled={!!made}
          placeholder={t('For example: cleaned the flour room')}
        />
      </label>
      <label className="field">
        {t('Details (optional)')}
        <textarea
          className="input"
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          maxLength={2000}
          rows={2}
          disabled={!!made}
        />
      </label>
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
      <ErrorBox error={err} />
      <button className="btn big" type="submit" disabled={busy || !title.trim()}>
        <Icon name="camera" /> {busy ? t('Uploading…') : t('Take photo and log it')}
      </button>
      {made ? (
        <span className="muted small center">
          {t('Saved without a photo yet. Take the photo to log it, or cancel to remove it.')}
        </span>
      ) : (
        <span className="muted small center">
          {t('Use the camera now. Pictures from the gallery are not accepted.')}
        </span>
      )}
      <button type="button" className="btn ghost" disabled={busy} onClick={() => void cancel()}>
        {t('Cancel')}
      </button>
    </form>
  );
}

/** "For everyone", "For Mina, Joon" or "For the admins" (ingredient orders). */
function forText(task: Task): string {
  if (task.forAll) return t('For everyone');
  if (task.assignees.length)
    return t('For {name}', { name: task.assignees.map((p) => p.name).join(', ') });
  return t('For the admins');
}

/**
 * Who a task is for (decided 2026-11-24): everyone, including people who join later, or any number
 * of employees. Several people share one task; whoever does it takes the photo.
 */
function WhoPicker({
  forAll,
  chosen,
  onChange,
}: {
  forAll: boolean;
  chosen: string[];
  onChange: (forAll: boolean, chosen: string[]) => void;
}) {
  const members = useApi<{ items: Member[] }>('/members');
  const employees = (members.data?.items ?? []).filter(
    (m) => m.status === 'active' && m.role === 'employee',
  );
  return (
    <fieldset className="field who">
      <legend>{t('For')}</legend>
      <div className="row wrap">
        <label className="chip">
          <input
            type="checkbox"
            checked={forAll}
            onChange={(e) => onChange(e.target.checked, e.target.checked ? [] : chosen)}
          />
          {t('Everyone (also people who join later)')}
        </label>
        {employees.map((m) => (
          <label key={m.user.id} className="chip" aria-disabled={forAll}>
            <input
              type="checkbox"
              disabled={forAll}
              checked={!forAll && chosen.includes(m.user.id)}
              onChange={(e) =>
                onChange(
                  false,
                  e.target.checked
                    ? [...chosen, m.user.id]
                    : chosen.filter((id) => id !== m.user.id),
                )
              }
            />
            {m.displayName || m.user.name}
          </label>
        ))}
      </div>
      {members.data && !employees.length ? (
        <span className="muted small">
          {t('No employees yet. Choose Everyone: people who join later will see the task.')}
        </span>
      ) : null}
      {!forAll && chosen.length > 1 ? (
        <span className="muted small">
          {t('One task for {n} people: whoever does it takes the photo, and it is done for all.', {
            n: chosen.length,
          })}
        </span>
      ) : null}
    </fieldset>
  );
}

const whoBody = (forAll: boolean, chosen: string[]) =>
  forAll ? { forAll: true } : { assigneeIds: chosen };

/**
 * New task (or repeating task), or editing an open one. Decided 2026-11-30: a repeating task is
 * edited here too (name, details, who, how often, from when); tasks it already made stay as they
 * are, and the next ones follow the change.
 */
function TaskForm({
  task,
  rule,
  onDone,
  onCancel,
}: {
  task?: Task;
  rule?: Rule;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const editing = Boolean(task ?? rule);
  const [open, setOpen] = useState(editing);
  const [title, setTitle] = useState(task?.title ?? rule?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? rule?.description ?? '');
  const [forAll, setForAll] = useState(task?.forAll ?? rule?.forAll ?? false);
  const [chosen, setChosen] = useState<string[]>(
    (task?.assignees ?? rule?.assignees ?? []).map((p) => p.id),
  );
  const [dueDate, setDueDate] = useState(task?.dueDate ?? rule?.startDate ?? today());
  const [repeat, setRepeat] = useState<'none' | Rule['frequency']>(rule?.frequency ?? 'none');
  const [weekdays, setWeekdays] = useState<number[]>(rule?.weekdays ?? []);
  const [err, setErr] = useState<ApiError | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const common = {
      title: title.trim(),
      ...whoBody(forAll, chosen),
      ...(description.trim() ? { description: description.trim() } : {}),
    };
    try {
      if (task) {
        await patch(
          `/tasks/${task.id}`,
          { ...common, description: description.trim() || null, dueDate },
          { ifMatch: task.version },
        );
        toast.ok(t('Task saved'), title.trim());
      } else if (rule) {
        await patch(
          `/recurring-tasks/${rule.id}`,
          {
            ...common,
            description: description.trim() || null,
            frequency: repeat === 'none' ? rule.frequency : repeat,
            startDate: dueDate,
            ...(repeat === 'weekly' ? { weekdays } : {}),
            ...(repeat === 'monthly' ? { dayOfMonth: Number(dueDate.slice(8, 10)) } : {}),
          },
          { ifMatch: rule.version },
        );
        toast.ok(t('Repeating task saved'), title.trim());
      } else if (repeat === 'none') {
        await post('/tasks', { ...common, dueDate });
        toast.ok(t('Task created'), title.trim());
      } else {
        await post('/recurring-tasks', {
          ...common,
          frequency: repeat,
          startDate: dueDate,
          ...(repeat === 'weekly' ? { weekdays } : {}),
          ...(repeat === 'monthly' ? { dayOfMonth: Number(dueDate.slice(8, 10)) } : {}),
        });
      }
      setRepeat('none');
      setWeekdays([]);
      setTitle('');
      setDescription('');
      setForAll(false);
      setChosen([]);
      setOpen(false);
      onDone();
    } catch (e2) {
      setErr(e2 as ApiError);
    }
  }

  if (!open)
    return (
      <button className="btn" style={{ alignSelf: 'center' }} onClick={() => setOpen(true)}>
        {t('New task')}
      </button>
    );
  return (
    <form className={editing ? 'stack' : 'card'} onSubmit={submit} data-testid="task-form">
      {editing ? null : <h2>{t('New task')}</h2>}
      <ErrorBox error={err} />
      <label className="field">
        {t('Title')}
        <input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="field">
        {t('Details')}
        <textarea
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <WhoPicker
        forAll={forAll}
        chosen={chosen}
        onChange={(all, ids) => {
          setForAll(all);
          setChosen(ids);
        }}
      />
      <div className="grid2">
        <label className="field">
          {repeat === 'none' ? t('Due') : t('Starting')}
          <input
            type="date"
            required
            min={editing ? undefined : today()}
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </label>
      </div>
      {task ? null : (
        <label className="field">
          {t('Repeat')}
          <Select
            value={repeat}
            onChange={(e) => {
              const v = e.target.value as typeof repeat;
              setRepeat(v);
              if (v === 'weekly' && !weekdays.length)
                setWeekdays([new Date(`${dueDate}T00:00:00Z`).getUTCDay()]);
            }}
          >
            {rule ? null : <option value="none">{t('Does not repeat')}</option>}
            <option value="daily">{t('Every day')}</option>
            <option value="weekly">{t('Every week on…')}</option>
            <option value="monthly">
              {t('Every month on day {day}', { day: Number(dueDate.slice(8, 10)) })}
            </option>
          </Select>
        </label>
      )}
      {repeat === 'weekly' ? (
        <div className="row wrap" role="group" aria-label={t('Weekdays')}>
          {WEEKDAYS.map((name, i) => (
            <label key={name} className="row" style={{ gap: 4 }}>
              <input
                type="checkbox"
                checked={weekdays.includes(i)}
                onChange={(e) =>
                  setWeekdays(
                    e.target.checked ? [...weekdays, i].sort() : weekdays.filter((d) => d !== i),
                  )
                }
              />
              {t(name)}
            </label>
          ))}
        </div>
      ) : null}
      {repeat !== 'none' ? (
        <span className="muted small">
          {t(
            'A new task is made on each of these days, starting {date}. Finished tasks still need a camera photo.',
            { date: formatDate(dueDate) },
          )}
        </span>
      ) : null}
      <div className="row">
        <button
          className="btn"
          disabled={(repeat === 'weekly' && !weekdays.length) || (!forAll && !chosen.length)}
        >
          {editing ? t('Save') : repeat === 'none' ? t('Create task') : t('Start repeating task')}
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            setOpen(false);
            onCancel?.();
          }}
        >
          {t('Cancel')}
        </button>
      </div>
    </form>
  );
}

/** ING-5, ING-6: requested → fulfilled (bought) → checked. */
function IngredientOrders({ admin }: { admin: boolean }) {
  const { data, reload } = useApi<{ items: IngOrder[] }>('/ingredient-orders', 60_000);
  const [err, setErr] = useState<ApiError | null>(null);
  const open = (data?.items ?? []).filter((o) => o.status !== 'checked');
  if (!open.length) return null;
  async function act(id: string, step: 'fulfil' | 'check') {
    setErr(null);
    try {
      await post(`/ingredient-orders/${id}/${step}`);
      reload();
    } catch (e) {
      setErr(e as ApiError);
    }
  }
  return (
    <section className="card">
      <h2>{t('Ingredient orders')}</h2>
      <ErrorBox error={err} />
      {open.map((o) => (
        <div key={o.id} className="row between wrap">
          <span>
            <b>{o.ingredient.name}</b> × {t('{n} packs', { n: o.quantity })} (
            {o.ingredient.packQuantity} {o.ingredient.packUnit}) · {o.ingredient.source}
            <br />
            <span className="muted small">
              {t('Asked by {name}', { name: o.requestedBy?.name ?? t('someone') })}
              {o.note ? ` · “${o.note}”` : ''}
            </span>
          </span>
          {o.status === 'requested' ? (
            admin ? (
              <button className="btn" onClick={() => act(o.id, 'fulfil')}>
                {t('Bought')}
              </button>
            ) : (
              <span className="pill">{t('Requested')}</span>
            )
          ) : (
            <button className="btn ghost" onClick={() => act(o.id, 'check')}>
              {t('Arrived and checked')}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
