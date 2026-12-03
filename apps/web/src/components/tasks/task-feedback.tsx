'use client';

import { type FormEvent, useState } from 'react';
import {
  type ApiError,
  formatDate,
  formatDay,
  formatTime,
  post,
  put,
  type Schemas,
} from '../../lib/api';
import { t } from '../../lib/i18n';
import { useSession } from '../../lib/session';
import { ErrorBox } from '../ui';

type Task = Schemas['Task'];
type Kind = Schemas['TaskReactionKind'];

/** Decided 2026-12-04: the reactions people can leave on a done task. */
export const REACTIONS: { kind: Kind; emoji: string; label: string }[] = [
  { kind: 'thumbs_up', emoji: '👍', label: 'Good' },
  { kind: 'clap', emoji: '👏', label: 'Well done' },
  { kind: 'heart', emoji: '❤️', label: 'Love it' },
  { kind: 'fire', emoji: '🔥', label: 'Great' },
  { kind: 'thumbs_down', emoji: '👎', label: 'Not good' },
];
export const emojiOf = (k: unknown) => REACTIONS.find((r) => r.kind === k)?.emoji ?? '';

/**
 * Decided 2026-12-04: under a done task, reactions and comments. Anyone who sees the task reacts,
 * except the person who did it; they see who reacted, and can answer in the comments. The
 * person who did it is told of each reaction and comment.
 */
export function TaskFeedback({
  task,
  onChange,
}: {
  task: Task;
  onChange: (t: Pick<Task, 'reactions' | 'comments'>) => void;
}) {
  const { me } = useSession();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [text, setText] = useState('');
  const [writing, setWriting] = useState(false);
  const mine = task.reactions.find((r) => r.person.id === me?.id)?.reaction ?? null;
  const doer = task.completedBy?.id === me?.id;

  async function react(kind: Kind) {
    setBusy(true);
    setErr(null);
    try {
      const res = await put<Task>(`/tasks/${task.id}/reaction`, {
        reaction: mine === kind ? null : kind,
      });
      onChange(res);
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await post<Task>(`/tasks/${task.id}/comments`, { body: text });
      onChange(res);
      setText('');
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  const shown = doer
    ? REACTIONS.filter((r) => task.reactions.some((x) => x.reaction === r.kind))
    : REACTIONS;
  return (
    <div className="tfb" data-testid="task-feedback">
      {shown.length ? (
        <div className="tfb-reacts" role="group" aria-label={t('Reactions')}>
          {shown.map((r) => {
            const who = task.reactions.filter((x) => x.reaction === r.kind);
            return (
              <button
                key={r.kind}
                type="button"
                className={mine === r.kind ? 'tfb-react on' : 'tfb-react'}
                aria-pressed={mine === r.kind}
                aria-label={t(r.label)}
                title={who.length ? who.map((x) => x.person.name).join(', ') : t(r.label)}
                disabled={busy || doer}
                onClick={() => void react(r.kind)}
                data-testid={`react-${r.kind}`}
              >
                <span aria-hidden>{r.emoji}</span>
                {who.length ? <span className="tfb-n">{who.length}</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}
      {task.reactions.length ? (
        <span className="muted small tfb-who" data-testid="reacted-by">
          {task.reactions.map((x) => `${emojiOf(x.reaction)} ${x.person.name}`).join(' · ')}
        </span>
      ) : null}
      {task.comments.length ? (
        <ul className="tfb-comments">
          {task.comments.map((c) => (
            <li
              key={c.id}
              className={c.author.id === me?.id ? 'tfb-c me' : 'tfb-c'}
              data-testid="task-comment"
            >
              <span className="tfb-c-head">
                <b>{c.author.name}</b>
                <span className="muted small">
                  {formatDay(c.createdAt)} {formatTime(c.createdAt)}
                </span>
              </span>
              <span className="tfb-c-body">{c.body}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <ErrorBox error={err} />
      {writing || task.comments.length ? (
        <form className="tfb-form" onSubmit={(e) => void send(e)}>
          <input
            className="input"
            value={text}
            maxLength={1000}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('Write a comment…')}
            aria-label={t('Comment')}
            autoFocus={writing && !task.comments.length}
          />
          <button className="btn" disabled={busy || !text.trim()}>
            {t('Send')}
          </button>
        </form>
      ) : (
        <button
          type="button"
          className="btn ghost tfb-open"
          onClick={() => setWriting(true)}
          data-testid="task-comment-open"
        >
          💬 {t('Comment')}
        </button>
      )}
    </div>
  );
}
