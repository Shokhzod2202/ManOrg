import type { Schemas } from '@manorg/contracts';
import { mark } from './mark';

type Task = Schemas['Task'];
type Rule = Schemas['RecurringTask'];

/** Sunday first, as the server counts weekdays. */
export const WEEKDAYS = [
  mark('Sun'),
  mark('Mon'),
  mark('Tue'),
  mark('Wed'),
  mark('Thu'),
  mark('Fri'),
  mark('Sat'),
];

/** Decided 2026-12-04: the reactions people can leave on a done task. */
export const REACTIONS: { kind: Schemas['TaskReactionKind']; emoji: string; label: string }[] = [
  { kind: 'thumbs_up', emoji: '👍', label: mark('Good') },
  { kind: 'clap', emoji: '👏', label: mark('Well done') },
  { kind: 'heart', emoji: '❤️', label: mark('Love it') },
  { kind: 'fire', emoji: '🔥', label: mark('Great') },
  { kind: 'thumbs_down', emoji: '👎', label: mark('Not good') },
];
export const emojiOf = (kind: unknown) => REACTIONS.find((r) => r.kind === kind)?.emoji ?? '';

/** The form for a task, or for a repeating task when `repeat` is not "none". */
export interface TaskDraft {
  title: string;
  details: string;
  forAll: boolean;
  chosen: string[];
  /** The day it is due; for a repeating task, the day it starts. */
  day: string;
  repeat: 'none' | Rule['frequency'];
  weekdays: number[];
}

export function taskDraft(today: string, from?: { task?: Task; rule?: Rule }): TaskDraft {
  const { task, rule } = from ?? {};
  const old = task ?? rule;
  return {
    title: old?.title ?? '',
    details: old?.description ?? '',
    forAll: old?.forAll ?? false,
    chosen: (old?.assignees ?? []).map((p) => p.id),
    day: task?.dueDate ?? rule?.startDate ?? today,
    repeat: rule?.frequency ?? 'none',
    weekdays: rule?.weekdays ?? [],
  };
}

/** Choosing "every week" starts on the weekday of the chosen day. */
export function withRepeat(d: TaskDraft, repeat: TaskDraft['repeat']): TaskDraft {
  return {
    ...d,
    repeat,
    weekdays:
      repeat === 'weekly' && !d.weekdays.length
        ? [new Date(`${d.day}T00:00:00Z`).getUTCDay()]
        : d.weekdays,
  };
}

export const taskReady = (d: TaskDraft) =>
  Boolean(d.title.trim() && d.day) &&
  (d.forAll || d.chosen.length > 0) &&
  (d.repeat !== 'weekly' || d.weekdays.length > 0);

/** What saving the form sends: a new task or rule, or a change to one. */
export function taskRequest(d: TaskDraft, from?: { task?: Task; rule?: Rule }) {
  const old = from?.task ?? from?.rule;
  const text = d.details.trim();
  const common = {
    title: d.title.trim(),
    ...(d.forAll ? { forAll: true } : { assigneeIds: d.chosen }),
    // Emptied details are taken off; a new task simply has none.
    ...(text ? { description: text } : old ? { description: null } : {}),
  };
  const repeats = d.repeat !== 'none' && !from?.task;
  return {
    path: `${repeats ? '/recurring-tasks' : '/tasks'}${old ? `/${old.id}` : ''}`,
    ifMatch: old?.version,
    body: repeats
      ? {
          ...common,
          frequency: d.repeat,
          startDate: d.day,
          ...(d.repeat === 'weekly' ? { weekdays: d.weekdays } : {}),
          ...(d.repeat === 'monthly' ? { dayOfMonth: Number(d.day.slice(8, 10)) } : {}),
        }
      : { ...common, dueDate: d.day },
  };
}

/** An ended rule makes no more tasks. */
export const ruleEnded = (r: Pick<Rule, 'endDate'>, today: string) =>
  r.endDate !== null && r.endDate < today;

/** "Every Mon, Wed" and the like, in the reader's language. */
export function repeatText(
  r: Pick<Rule, 'frequency' | 'weekdays' | 'dayOfMonth'>,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string {
  if (r.frequency === 'daily') return t('Every day');
  if (r.frequency === 'weekly')
    return t('Every {days}', { days: r.weekdays.map((d) => t(WEEKDAYS[d]!)).join(', ') });
  return r.dayOfMonth === 31
    ? t('Every month on the last day')
    : t('Every month on day {day}', { day: r.dayOfMonth ?? 1 });
}
