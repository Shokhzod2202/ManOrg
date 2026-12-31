import type { Schemas } from '@manorg/contracts';
import { describe, expect, it } from 'vitest';
import { repeatText, ruleEnded, taskDraft, taskReady, taskRequest, withRepeat } from './task-rules';

const day = '2026-12-30'; // a Wednesday
const task = {
  id: 't1',
  version: 4,
  title: 'Clean',
  description: 'All of it',
  forAll: false,
  assignees: [{ id: 'a', name: 'A' }],
  dueDate: '2026-12-31',
} as Schemas['Task'];
const rule = {
  ...task,
  id: 'r1',
  frequency: 'weekly',
  weekdays: [1, 3],
  startDate: day,
} as unknown as Schemas['RecurringTask'];
const words = (text: string, vars?: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars?.[k]));

describe('task form', () => {
  it('needs a title, a day and somebody it is for', () => {
    const d = taskDraft(day);
    expect(taskReady(d)).toBe(false);
    expect(taskReady({ ...d, title: ' ', forAll: true })).toBe(false);
    expect(taskReady({ ...d, title: 'Clean', forAll: true })).toBe(true);
    expect(taskReady({ ...d, title: 'Clean', chosen: ['a'] })).toBe(true);
    expect(taskReady({ ...d, title: 'Clean', forAll: true, repeat: 'weekly' })).toBe(false);
  });
  it('sends a new task without empty details', () => {
    expect(taskRequest({ ...taskDraft(day), title: ' Clean ', forAll: true })).toEqual({
      path: '/tasks',
      ifMatch: undefined,
      body: { title: 'Clean', forAll: true, dueDate: day },
    });
  });
  it('takes emptied details off a task that had them', () => {
    expect(taskRequest({ ...taskDraft(day, { task }), details: '' }, { task })).toEqual({
      path: '/tasks/t1',
      ifMatch: 4,
      body: { title: 'Clean', assigneeIds: ['a'], description: null, dueDate: '2026-12-31' },
    });
  });
  it('starts a weekly task on the weekday of its first day', () => {
    const d = withRepeat({ ...taskDraft(day), title: 'Clean', forAll: true }, 'weekly');
    expect(taskRequest(d).body).toMatchObject({ frequency: 'weekly', weekdays: [3] });
    expect(taskRequest(withRepeat(d, 'monthly')).body).toEqual({
      title: 'Clean',
      forAll: true,
      frequency: 'monthly',
      startDate: day,
      dayOfMonth: 30,
    });
  });
  it('changes a repeating task at its own address', () => {
    expect(taskRequest(taskDraft(day, { rule }), { rule })).toMatchObject({
      path: '/recurring-tasks/r1',
      ifMatch: 4,
      body: { frequency: 'weekly', weekdays: [1, 3], startDate: day },
    });
  });
});

describe('repeating tasks', () => {
  it('says how often', () => {
    const r = { frequency: 'weekly' as const, weekdays: [1, 3], dayOfMonth: null };
    expect(repeatText(r, words)).toBe('Every Mon, Wed');
    expect(repeatText({ ...r, frequency: 'daily' }, words)).toBe('Every day');
    expect(repeatText({ ...r, frequency: 'monthly', dayOfMonth: 5 }, words)).toBe(
      'Every month on day 5',
    );
    expect(repeatText({ ...r, frequency: 'monthly', dayOfMonth: 31 }, words)).toBe(
      'Every month on the last day',
    );
  });
  it('is ended only after its last day', () => {
    expect(ruleEnded({ endDate: day }, day)).toBe(false);
    expect(ruleEnded({ endDate: '2026-12-29' }, day)).toBe(true);
    expect(ruleEnded({ endDate: null }, day)).toBe(false);
  });
});
