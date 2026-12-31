import type { Schemas } from '@manorg/contracts';

type Day = Schemas['OutputDay'];

export const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

export const monthRange = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
};

/** Expected time ÷ time worked (cleaning left out): 100% is the expected pace. */
export function pace(expected: number, worked: number, cleaningMinutes: number): number | null {
  const making = worked - cleaningMinutes;
  return making > 0 && expected > 0 ? Math.round((expected / making) * 100) : null;
}

export const oneDecimal = (n: number) => Math.round(n * 10) / 10;
export const paceText = (p: number | null) => (p === null ? '—' : `${p}%`);
export const perHour = (items: number, minutes: number) =>
  minutes > 0 ? String(oneDecimal(items / (minutes / 60))) : '—';

/**
 * One person's month, newest day first, with what they made, the hours worked and the month's
 * totals; a search keeps only the days and lines with that product.
 */
export function outputMonth(
  days: Day[],
  hours: { date: string; minutes: number }[],
  search: string,
) {
  const worked = new Map(hours.map((d) => [d.date, d.minutes]));
  const all = days
    .map((d) => ({ ...d, worked: worked.get(d.date) ?? 0 }))
    .filter((d) => d.personal.length || d.team.length || d.cleaningMinutes > 0 || d.worked > 0)
    .reverse();
  const query = search.trim().toLowerCase();
  const has = (l: { name: string }) => l.name.toLowerCase().includes(query);
  const shown = query
    ? all
        .map((d) => ({ ...d, personal: d.personal.filter(has), team: d.team.filter(has) }))
        .filter((d) => d.personal.length || d.team.length)
    : all;
  const sum = (list: typeof all, f: (d: (typeof all)[number]) => number) =>
    list.reduce((n, d) => n + f(d), 0);
  // Pace and items per hour only from days with finished hours, so a missing End shift does not
  // make the month look faster than it was.
  const timed = all.filter((d) => d.worked > 0);
  const total = {
    items: oneDecimal(sum(all, (d) => d.creditedQuantity)),
    worked: sum(all, (d) => d.worked),
    expected: Math.round(sum(all, (d) => d.expectedMinutes)),
    cleaning: sum(all, (d) => d.cleaningMinutes),
  };
  return {
    days: all,
    shown,
    query,
    /** Pieces of the searched product. */
    found: oneDecimal(
      sum(
        shown,
        (d) =>
          d.personal.reduce((n, l) => n + l.quantity, 0) +
          d.team.reduce((n, l) => n + l.creditedQuantity, 0),
      ),
    ),
    total,
    perHour: perHour(
      sum(timed, (d) => d.creditedQuantity),
      total.worked,
    ),
    pace: pace(
      sum(timed, (d) => d.expectedMinutes),
      total.worked,
      sum(timed, (d) => d.cleaningMinutes),
    ),
    /** Days with output but no finished shift. */
    untimed: all.filter((d) => d.creditedQuantity > 0 && d.worked === 0).length,
  };
}

interface EfficiencyDay {
  date: string;
  minutes: number;
  products: unknown[];
}
/**
 * Decided 2026-11-29: output on a day without a finished shift, while the day before has hours
 * but no output, is usually a night shift logged the morning after. Returns that day before.
 */
export function nightShiftDay(d: EfficiencyDay, days: EfficiencyDay[]): string | null {
  if (d.minutes > 0 || !d.products.length) return null;
  const prev = new Date(Date.parse(d.date) - 86_400_000).toISOString().slice(0, 10);
  const before = days.find((x) => x.date === prev);
  return before && before.minutes > 0 && !before.products.length ? prev : null;
}

/** Decided 2026-11-29: each team's cooking of a day once, with the whole number and who cooked. */
export function teamCooking(people: { output?: Pick<Day, 'team'> | null }[]) {
  const seen = new Map<
    string,
    { key: string; team: string; product: string; quantity: number; members: string[] }
  >();
  for (const l of people.flatMap((p) => p.output?.team ?? [])) {
    const key = `${l.team.id}:${l.productId}`;
    if (!seen.has(key))
      seen.set(key, {
        key,
        team: l.team.name,
        product: l.name,
        quantity: l.quantity,
        members: l.members.map((m) => m.name),
      });
  }
  return [...seen.values()];
}
