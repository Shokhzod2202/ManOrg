import type { Schemas } from '@manorg/contracts';
import { describe, expect, it } from 'vitest';
import {
  anyEntered,
  arrived,
  dayForm,
  mySavedLines,
  outputToSave,
  pinnedTasks,
  savedTotals,
  sending,
} from './my-output';
import { monthRange, outputMonth, pace, shiftMonth } from './output-days';

const ME = 'me';
const member = (id: string, name: string) => ({ id, name });
const day = (over: Partial<Schemas['OutputDay']> = {}): Schemas['OutputDay'] => ({
  date: '2026-12-30',
  personal: [
    { productId: 'somsa', name: 'Somsa', quantity: 10, expectedMinutes: 20, enteredBy: null },
  ],
  team: [
    {
      team: member('t1', 'Morning'),
      loggedBy: ME,
      members: [member(ME, 'Mina'), member('o', 'Otabek')],
      productId: 'bread',
      name: 'Bread',
      quantity: 30,
      creditedQuantity: 15,
      enteredBy: null,
    },
    {
      team: member('t2', 'Evening'),
      loggedBy: 'o',
      members: [member(ME, 'Mina'), member('o', 'Otabek')],
      productId: 'cake',
      name: 'Cake',
      quantity: 4,
      creditedQuantity: 2,
      enteredBy: null,
    },
  ],
  cleaningHours: 0.5,
  cleaningMinutes: 30,
  creditedQuantity: 27,
  expectedMinutes: 120,
  ...over,
});
const save = (boxes: Record<string, Record<string, number>>, over = {}) =>
  outputToSave({
    boxes,
    cleaning: 10,
    correcting: false,
    day: day(),
    teams: [],
    meId: ME,
    ...over,
  });

describe('an admin filling in a day for someone', () => {
  it('lists assigned products first, then others already on the day', () => {
    const f = dayForm(day(), [member('bread', 'Bread'), member('pie', 'Pie')], [], ME);
    expect(f.products.map((p) => p.id)).toEqual(['bread', 'pie', 'somsa', 'cake']);
  });

  it('offers their teams and the teams they logged in, not a teammate’s', () => {
    const evening = { ...member('t3', 'Night'), members: [member(ME, 'Mina')] };
    const f = dayForm(day(), [], [evening], ME);
    expect(f.teams).toEqual([
      { id: 't3', name: 'Night', members: ['Mina'] },
      { id: 't1', name: 'Morning', members: ['Mina', 'Otabek'] },
    ]);
    expect(f.fromTeammates.map((l) => [l.name, l.by])).toEqual([['Cake', 'Otabek']]);
  });

  it('says who entered a number', () => {
    const d = day();
    d.personal[0]!.enteredBy = member('a', 'Aziz');
    const f = dayForm(d, [], [], ME);
    expect(f.enteredBy('personal', 'somsa')).toEqual(member('a', 'Aziz'));
    expect(f.enteredBy('t1', 'bread')).toBeNull();
    expect(f.enteredBy('t2', 'cake')).toBeNull();
  });
});

describe('logging output', () => {
  it('adds what was made since the last save, and leaves teammates’ lines alone', () => {
    const s = save({ personal: { somsa: 5, pie: 3 }, t1: { bread: 0 } });
    expect(s.lines).toEqual([
      { productId: 'somsa', quantity: 15, teamId: null },
      { productId: 'pie', quantity: 3, teamId: null },
      { productId: 'bread', quantity: 30, teamId: 't1' },
    ]);
    expect(s.cleaningMinutes).toBe(40);
    expect(s.total('somsa')).toBe(15);
    expect(s.entered.map((e) => e.productId)).toEqual(['somsa', 'pie']);
  });

  it('replaces the saved numbers only while correcting, and an emptied box removes its line', () => {
    const boxes = savedTotals(day(), ME);
    expect(boxes).toEqual({ personal: { somsa: 10 }, t1: { bread: 30 } });
    boxes.personal!.somsa = 0;
    const s = save(boxes, { correcting: true });
    expect(s.lines).toEqual([{ productId: 'bread', quantity: 30, teamId: 't1' }]);
    expect(s.cleaningMinutes).toBe(10);
  });

  it('asks about more made alone of what a team made too, from a teammate or in this save', () => {
    expect(save({ personal: { cake: 2 } }).alone).toEqual([
      { productId: 'cake', n: 2, team: 4, with: 'Otabek' },
    ]);
    const teams = [{ id: 't3', members: [member(ME, 'Mina'), member('s', 'Sardor')] }];
    expect(save({ personal: { pie: 1 }, t3: { pie: 6 } }, { teams }).alone).toEqual([
      { productId: 'pie', n: 1, team: 6, with: 'Sardor' },
    ]);
    // Saved alone already, nothing added now.
    expect(save({ t3: { somsa: 6 } }, { teams }).alone).toEqual([]);
  });

  it('does not count a save twice when its answer was lost', () => {
    const typed = { boxes: { personal: { somsa: 5 } }, cleaning: 10 };
    const draft = sending(typed, save(typed.boxes));
    // It never got there: everything is still to be saved.
    expect(arrived(draft, day(), ME)).toBeNull();
    const there = day({ cleaningMinutes: 40 });
    there.personal = [{ ...there.personal[0]!, quantity: 15 }];
    expect(arrived(draft, there, ME)).toEqual({ boxes: {}, cleaning: 0 });
    // Typed on after the press: only the rest is left.
    const more = { ...draft, boxes: { personal: { somsa: 7, pie: 1 } } };
    expect(arrived(more, there, ME)).toEqual({
      boxes: { personal: { somsa: 2, pie: 1 } },
      cleaning: 0,
    });
    expect(arrived(typed, there, ME)).toBeNull();
  });

  it('starts a new day from nothing', () => {
    expect(save({ personal: { somsa: 5 } }, { day: undefined }).cleaningMinutes).toBe(10);
    expect(anyEntered({ personal: { somsa: 0 } })).toBe(false);
    expect(mySavedLines(undefined, ME)).toEqual([]);
    expect(mySavedLines(day(), ME).map((l) => [l.name, l.team])).toEqual([
      ['Somsa', null],
      ['Bread', 'Morning'],
    ]);
  });

  it('pins tasks due today first, then the latest missed; later ones wait', () => {
    const at = (dueDate: string | null) => ({ dueDate });
    const { mine, late } = pinnedTasks(
      [at(null), at('2026-12-20'), at('2026-12-29'), at('2026-12-31'), at('2026-12-30')],
      '2026-12-30',
    );
    expect(mine.map((x) => x.dueDate)).toEqual(['2026-12-30', '2026-12-29', '2026-12-20', null]);
    expect(late).toBe(2);
  });
});

describe('a month of output', () => {
  it('knows months', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(pace(120, 150, 30)).toBe(100);
    expect(pace(120, 30, 30)).toBeNull();
  });

  it('leaves days without a finished shift out of pace, and searches by product', () => {
    const days = [day({ date: '2026-12-28' }), day({ date: '2026-12-29', team: [] })];
    const m = outputMonth(days, [{ date: '2026-12-29', minutes: 150 }], '');
    expect(m.days.map((d) => d.date)).toEqual(['2026-12-29', '2026-12-28']);
    expect([m.pace, m.perHour, m.untimed, m.total.items]).toEqual([100, '10.8', 1, 54]);
    const s = outputMonth(days, [], ' brea');
    expect(s.shown.map((d) => d.date)).toEqual(['2026-12-28']);
    expect(s.found).toBe(15);
  });
});
