/** Roadmap "Pre-order and pickup": when an order can be picked up. Times are the store's, Seoul. */
const SEOUL = 9 * 3_600_000;
export const PICKUP_DAYS = 7;

/** A moment's day and time in Seoul, as the form's fields hold them. */
export function seoulParts(ms: number): { day: string; time: string } {
  const iso = new Date(ms + SEOUL).toISOString();
  return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export const pickupIso = (day: string, time: string) =>
  new Date(`${day}T${time}:00+09:00`).toISOString();

/** Today and the days after it that can be chosen. */
export const pickupDays = (now: number): string[] =>
  Array.from({ length: PICKUP_DAYS }, (_, i) => seoulParts(now + i * 86_400_000).day);

/** The time offered first: an hour from now on the next half hour, or 10:00 when that is late. */
export function firstPickup(now: number): { day: string; time: string } {
  const half = 30 * 60_000;
  const at = seoulParts(Math.ceil((now + 2 * half) / half) * half);
  const today = seoulParts(now).day;
  if (at.time < '09:00') return { day: at.day, time: '10:00' };
  if (at.day === today && at.time <= '21:00') return at;
  return { day: seoulParts(now + 86_400_000).day, time: '10:00' };
}
