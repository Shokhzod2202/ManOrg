import type { Schemas } from '@manorg/contracts';

type Day = Schemas['OutputDay'];
type Team = Schemas['Team'];
/** What is in the boxes: by "personal" or a team's id, then by product. */
export type Boxes = Record<string, Record<string, number>>;

/** What the person saved for the day: own lines, and the team lines they logged themselves. */
export function savedTotals(day: Day | undefined, meId: string | undefined): Boxes {
  const next: Boxes = { personal: {} };
  const put = (key: string, productId: string, n: number) => {
    (next[key] ??= {})[productId] = n;
  };
  day?.personal.forEach((l) => put('personal', l.productId, l.quantity));
  // Only the person's own team lines are theirs to change; a teammate's show read-only.
  day?.team
    .filter((l) => l.loggedBy === meId)
    .forEach((l) => put(l.team.id, l.productId, l.quantity));
  return next;
}

const filled = (boxes: Boxes) =>
  Object.entries(boxes).flatMap(([key, m]) =>
    Object.entries(m)
      .filter(([, n]) => n > 0)
      .map(([productId, quantity]) => ({ key, productId, quantity })),
  );

export const anyEntered = (boxes: Boxes): boolean => filled(boxes).length > 0;

/**
 * What a save sends. Decided 2026-11-30: the boxes are for what was made since the last save and
 * are added to the saved numbers; only while correcting do they replace them.
 */
export function outputToSave(x: {
  boxes: Boxes;
  cleaning: number;
  correcting: boolean;
  day: Day | undefined;
  teams: Team[];
  meId: string | undefined;
}) {
  const { boxes, day, meId, correcting } = x;
  const entered = filled(boxes);
  const totals = correcting ? boxes : savedTotals(day, meId);
  if (!correcting)
    for (const e of entered) {
      const m = (totals[e.key] ??= {});
      m[e.productId] = (m[e.productId] ?? 0) + e.quantity;
    }
  const lines = filled(totals).map(({ key, productId, quantity }) => ({
    productId,
    quantity,
    teamId: key === 'personal' ? null : key,
  }));
  return {
    entered,
    lines,
    cleaningMinutes: correcting
      ? x.cleaning
      : Math.min(1440, (day?.cleaningMinutes ?? 0) + x.cleaning),
    alone: madeAlone(lines, day, x.teams, meId),
    /** The day's total of a product, over all its lines. */
    total: (id: string) =>
      lines.filter((l) => l.productId === id).reduce((n, l) => n + l.quantity, 0),
  };
}

/** Decided 2026-11-29: more made alone on a day it was also made in a team is asked first. */
function madeAlone(
  lines: { productId: string; quantity: number; teamId: string | null }[],
  day: Day | undefined,
  teams: Team[],
  meId: string | undefined,
) {
  const names = (members: { id: string; name: string }[]) =>
    members
      .filter((m) => m.id !== meId)
      .map((m) => m.name)
      .join(', ');
  const before = new Map(day?.personal.map((l) => [l.productId, l.quantity]) ?? []);
  const inTeam = new Map<string, { team: number; with: string }>();
  for (const l of day?.team ?? [])
    if (l.loggedBy !== meId) inTeam.set(l.productId, { team: l.quantity, with: names(l.members) });
  for (const l of lines)
    if (l.teamId && !inTeam.has(l.productId))
      inTeam.set(l.productId, {
        team: l.quantity,
        with: names(teams.find((tm) => tm.id === l.teamId)?.members ?? []),
      });
  return lines
    .filter(
      (l) => !l.teamId && inTeam.has(l.productId) && l.quantity > (before.get(l.productId) ?? 0),
    )
    .map((l) => ({
      productId: l.productId,
      n: l.quantity - (before.get(l.productId) ?? 0),
      ...inTeam.get(l.productId)!,
    }));
}

/** What was typed and not saved yet, with the last save that got no answer. */
export interface OutputDraft {
  boxes: Boxes;
  cleaning: number;
  sent?: { boxes: Boxes; cleaning: number; totals: string };
}
const sign = (totals: Boxes, cleaning: number) =>
  JSON.stringify([
    filled(totals)
      .map((l) => `${l.key} ${l.productId} ${l.quantity}`)
      .sort(),
    cleaning,
  ]);

/** Remembers a save before it goes out, so a lost answer cannot make it count twice. */
export const sending = (
  draft: OutputDraft,
  x: Pick<ReturnType<typeof outputToSave>, 'lines' | 'cleaningMinutes'>,
): OutputDraft => {
  const totals: Boxes = {};
  for (const l of x.lines) (totals[l.teamId ?? 'personal'] ??= {})[l.productId] = l.quantity;
  const { boxes, cleaning } = draft;
  return { boxes, cleaning, sent: { boxes, cleaning, totals: sign(totals, x.cleaningMinutes) } };
};

/** The server has that save after all: only what was typed after it is still to be saved. */
export function arrived(
  draft: OutputDraft,
  day: Day | undefined,
  meId: string | undefined,
): OutputDraft | null {
  const { sent } = draft;
  if (!sent || !day || sign(savedTotals(day, meId), day.cleaningMinutes) !== sent.totals)
    return null;
  const boxes: Boxes = {};
  for (const l of filled(draft.boxes)) {
    const left = l.quantity - (sent.boxes[l.key]?.[l.productId] ?? 0);
    if (left > 0) (boxes[l.key] ??= {})[l.productId] = left;
  }
  return { boxes, cleaning: Math.max(0, draft.cleaning - sent.cleaning) };
}

/** The person's saved lines of a day, own first, then the team lines they logged. */
export const mySavedLines = (day: Day | undefined, meId: string | undefined) => [
  ...(day?.personal ?? []).map((l) => ({
    key: `p${l.productId}`,
    name: l.name,
    n: l.quantity,
    team: null as string | null,
  })),
  ...(day?.team ?? [])
    .filter((l) => l.loggedBy === meId)
    .map((l) => ({
      key: `${l.team.id}${l.productId}`,
      name: l.name,
      n: l.quantity,
      team: l.team.name as string | null,
    })),
];

interface Named {
  id: string;
  name: string;
}
/** What an admin can fill in for one person's day, and who entered what is saved. */
export function dayForm(
  day: Day | undefined,
  assigned: Named[],
  teams: (Named & { members: { name: string }[] })[],
  personId: string,
) {
  const once = <T extends Named>(list: T[]) =>
    list.filter((x, i) => list.findIndex((y) => y.id === x.id) === i);
  const own = (day?.team ?? []).filter((l) => l.loggedBy === personId);
  return {
    // Products already on the day stay listed even if no longer assigned.
    products: once([
      ...assigned.map((p) => ({ id: p.id, name: p.name })),
      ...[...(day?.personal ?? []), ...(day?.team ?? [])].map((l) => ({
        id: l.productId,
        name: l.name,
      })),
    ]),
    // Every team they belong to, plus the teams they logged in that day.
    teams: once([
      ...teams.map((x) => ({ id: x.id, name: x.name, members: x.members.map((m) => m.name) })),
      ...own.map((l) => ({ ...l.team, members: l.members.map((m) => m.name) })),
    ]),
    /** Corrected on the teammate's own day. */
    fromTeammates: (day?.team ?? [])
      .filter((l) => l.loggedBy !== personId)
      .map((l) => ({ ...l, by: l.members.find((m) => m.id === l.loggedBy)?.name ?? '' })),
    enteredBy: (key: string, productId: string) =>
      (key === 'personal'
        ? day?.personal.find((l) => l.productId === productId)
        : own.find((l) => l.team.id === key && l.productId === productId)
      )?.enteredBy ?? null,
  };
}

interface PinnedTask {
  dueDate: string | null;
}
/**
 * Decided 2026-11-30: tasks due today or missed stay on top of Output. Today's first, then the
 * most recently missed: with only a few shown, old misses wait on Tasks.
 */
export function pinnedTasks<T extends PinnedTask>(items: T[], day: string) {
  const rank = (x: T) => (x.dueDate === day ? 0 : x.dueDate ? 1 : 2);
  const mine = items
    .filter((x) => !x.dueDate || x.dueDate <= day)
    .sort((a, b) => rank(a) - rank(b) || (b.dueDate ?? '').localeCompare(a.dueDate ?? ''));
  return { mine, late: mine.filter((x) => x.dueDate && x.dueDate < day).length };
}
