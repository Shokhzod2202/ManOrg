import { metresBetween } from '../common/distance';

export interface RoutePoint {
  id: string;
  latitude: number;
  longitude: number;
  /** HH:MM it is expected, if any. */
  time: string | null;
}
type Spot = { latitude: number; longitude: number };

/** Above this many stops only one first guess is improved, so planning stays instant. */
const MANY = 30;

/**
 * Decided 2026-12-30: the stops of a day in the shortest order, measured in straight lines (no
 * paid road service). With a start (the seller's own place) it is a round trip; without one it is
 * the shortest way through all of them. A round trip can be driven both ways: the way that agrees
 * with the expected times wins, then the one whose first stop is nearest.
 */
export function planRoute<T extends RoutePoint>(start: Spot | null, stops: T[]): T[] {
  if (stops.length < 2) return [...stops];
  const n = stops.length;
  // Row and column n is the start; without one it is 0 from everywhere, which leaves an open way.
  const d = Array.from({ length: n + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => {
      if (i === j) return 0;
      const a = i === n ? start : stops[i]!;
      const b = j === n ? start : stops[j]!;
      return a && b ? metresBetween(a, b) : 0;
    }),
  );
  const length = (r: number[]) =>
    r.reduce((sum, at, i) => sum + d[i ? r[i - 1]! : n]![at]!, 0) + d[r[n - 1]!]![n]!;

  const nearest = (first: number) => {
    const route = [first];
    const left = new Set(stops.keys());
    left.delete(first);
    while (left.size) {
      const at = route[route.length - 1]!;
      let best = -1;
      for (const j of left) if (best < 0 || d[at]![j]! < d[at]![best]!) best = j;
      route.push(best);
      left.delete(best);
    }
    return route;
  };
  /** Turns parts of the route around, and moves single stops, for as long as it gets shorter. */
  const improve = (from: number[]) => {
    let route = from;
    let best = length(route);
    for (let again = true, rounds = 0; again && rounds < 50; rounds++) {
      again = false;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const tries: number[][] = [];
          if (i < j)
            tries.push([
              ...route.slice(0, i),
              ...route.slice(i, j + 1).reverse(),
              ...route.slice(j + 1),
            ]);
          const without = route.filter((_, k) => k !== i);
          tries.push([...without.slice(0, j), route[i]!, ...without.slice(j)]);
          for (const t of tries) {
            const l = length(t);
            // Half a metre, so rounding can never go round in circles.
            if (l < best - 0.5) {
              route = t;
              best = l;
              again = true;
            }
          }
        }
    }
    return { route, best };
  };

  const closest = [...stops.keys()].reduce((a, b) => (d[n]![b]! < d[n]![a]! ? b : a), 0);
  const firsts = n <= MANY ? [...stops.keys()] : [closest];
  const { route } = firsts
    .map((f) => improve(nearest(f)))
    .reduce((a, b) => (b.best < a.best - 0.5 ? b : a));
  const back = [...route].reverse();
  const late = (r: number[]) => {
    const times = r.map((i) => stops[i]!.time).filter((t): t is string => !!t);
    let count = 0;
    times.forEach((t, i) => times.slice(i + 1).forEach((u) => (count += u < t ? 1 : 0)));
    return count;
  };
  const turn = late(back) - late(route) || d[n]![back[0]!]! - d[n]![route[0]!]!;
  return (turn < 0 ? back : route).map((i) => stops[i]!);
}
