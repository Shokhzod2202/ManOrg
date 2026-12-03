'use client';

import Link from 'next/link';
import { formatDate, type Schemas, today } from '../../lib/api';
import { t } from '../../lib/i18n';
import { useApi } from '../../lib/use-api';

type Task = Schemas['Task'];

/** Decided 2026-12-03: at most three here, so the output inputs stay near the top. */
const SHOWN = 3;
const rank = (x: Task, day: string) => (x.dueDate === day ? 0 : x.dueDate ? 1 : 2);

/**
 * Decided 2026-11-30: the person's tasks for today and the ones not done yet stay pinned on top
 * of Output, flagged until they are done. A task still open after its day is shown red, and the
 * admins are told about it. "Do it" opens the task to finish it with a camera photo.
 */
export function PinnedTasks() {
  const { data } = useApi<{ items: Task[] }>('/tasks?status=open&type=general', 60_000);
  const day = today();
  const mine = (data?.items ?? [])
    .filter((x) => !x.dueDate || x.dueDate <= day)
    // Today's first, then the most recently missed: with only three shown, old misses wait on Tasks.
    .sort(
      (a, b) => rank(a, day) - rank(b, day) || (b.dueDate ?? '').localeCompare(a.dueDate ?? ''),
    );
  if (!mine.length) return null;
  const late = mine.filter((x) => x.dueDate && x.dueDate < day).length;
  return (
    <section
      className={late ? 'card pinned-tasks late' : 'card pinned-tasks'}
      data-testid="pinned-tasks"
    >
      <div className="row between wrap">
        <h2 style={{ margin: 0 }}>📌 {t('Your tasks')}</h2>
        <span className={late ? 'pill bad' : 'pill warn'}>
          {late ? t('{n} not done in time', { n: late }) : t('{n} to do today', { n: mine.length })}
        </span>
      </div>
      <ul className="pinned-list">
        {mine.slice(0, SHOWN).map((x) => {
          const overdue = Boolean(x.dueDate && x.dueDate < day);
          return (
            <li key={x.id} className={overdue ? 'overdue' : undefined}>
              <span>
                <b>{x.title}</b>{' '}
                <span className={overdue ? 'flag-text' : 'muted small'}>
                  {overdue
                    ? t('Not done · was due {date}', { date: formatDate(x.dueDate!) })
                    : x.dueDate
                      ? t('Due today')
                      : t('No due date')}
                </span>
              </span>
              <Link href={`/app/tasks#task-${x.id}`} className="btn small-btn">
                {t('Do it')}
              </Link>
            </li>
          );
        })}
      </ul>
      {mine.length > SHOWN ? (
        <Link href="/app/tasks" className="small" data-testid="pinned-more">
          {t('{n} more tasks · see all', { n: mine.length - SHOWN })}
        </Link>
      ) : null}
    </section>
  );
}
