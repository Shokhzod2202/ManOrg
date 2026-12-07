/** Whole won, the way people in Korea read prices. */
export function won(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return `₩${n.toLocaleString('ko-KR')}`;
}

/** Today's date in Seoul (the default time zone), YYYY-MM-DD, moved by some days. */
export function seoulDate(offsetDays = 0): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(Date.now() + offsetDays * 86_400_000));
}

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = iso.length === 10 ? new Date(`${iso}T00:00:00Z`) : new Date(iso);
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Days from today (Seoul) to a date; negative when it has passed. */
export function daysUntil(iso: string): number {
  return Math.round(
    (Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${seoulDate()}T00:00:00Z`)) / 86_400_000,
  );
}

/** "1 item", "3 items". */
export function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
