import type { Schemas } from '@manorg/contracts';

type Ingredient = Schemas['Ingredient'];

export type IngredientSort = 'due' | 'name' | 'day' | 'place' | 'price';
export interface IngredientFilter {
  q: string;
  places: string[];
  /** '' anyone, 'me', 'none', or a person. */
  who: string;
  /** '' any, 'today', 'none' for no fixed day, or a weekday 0 to 6 (Sunday first). */
  day: string;
}

/** Decided 2026-11-29: the list's sort orders; "To order first" is the old default. */
export function sortIngredients(
  list: Ingredient[],
  sort: IngredientSort,
  today: number,
): Ingredient[] {
  const byName = (a: Ingredient, b: Ingredient) => a.name.localeCompare(b.name);
  // Days from today, so the next order day comes first; no fixed day last.
  const daysAway = (i: Ingredient) =>
    i.orderSchedule ? (i.orderSchedule.weekday - today + 7) % 7 : 8;
  const place = (i: Ingredient) => i.sources[0]?.name ?? '\uffff';
  return [...list].sort((a, b) => {
    if (sort === 'name') return byName(a, b);
    if (sort === 'day') return daysAway(a) - daysAway(b) || byName(a, b);
    if (sort === 'place') return place(a).localeCompare(place(b)) || byName(a, b);
    if (sort === 'price') return (b.packPrice ?? -1) - (a.packPrice ?? -1) || byName(a, b);
    return Number(b.dueToday) - Number(a.dueToday) || byName(a, b);
  });
}

/** Decided 2026-11-29: search, and filter by place, who orders it and order day. */
export function filterIngredients(
  all: Ingredient[],
  { q, places, who, day }: IngredientFilter,
  meId: string | undefined,
): Ingredient[] {
  const query = q.trim().toLowerCase();
  const has = (name: string) => name.toLowerCase().includes(query);
  return all.filter(
    (i) =>
      (!query || has(i.name) || i.sources.some((s) => has(s.name))) &&
      (!places.length || i.sources.some((s) => places.includes(s.id))) &&
      (!who ||
        (who === 'none'
          ? !i.responsibleEmployees.length
          : i.responsibleEmployees.some((p) => p.id === (who === 'me' ? meId : who)))) &&
      (!day ||
        (day === 'none'
          ? !i.orderSchedule
          : day === 'today'
            ? i.dueToday
            : i.orderSchedule?.weekday === Number(day))),
  );
}

/** The places and people that the list's ingredients have, by name. */
export function filterChoices(all: Ingredient[]) {
  const byName = <T extends { id: string; name: string }>(list: T[]) =>
    [...new Map(list.map((x) => [x.id, x])).values()].sort((a, b) => a.name.localeCompare(b.name));
  return {
    places: byName(all.flatMap((i) => i.sources)),
    people: byName(all.flatMap((i) => i.responsibleEmployees)),
  };
}

/** Decided 2026-11-29: the colours offered for a place (any colour can be picked too). */
export const PLACE_COLORS = [
  '#2563eb',
  '#16a34a',
  '#ea580c',
  '#9333ea',
  '#0d9488',
  '#dc2626',
  '#ca8a04',
  '#db2777',
  '#64748b',
];
