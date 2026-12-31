/** What is typed on a number pad as a date: 20261231 reads 2026-12-31 while typing. */
export function dateTyped(text: string, before: string): string {
  // Taking a dash away takes the digit before it too, so Delete never gets stuck on a dash.
  const gone = before.endsWith('-') && text === before.slice(0, -1);
  const d = (gone ? text.slice(0, -1) : text).replace(/\D/g, '').slice(0, 8);
  if (d.length < 4 || (gone && d.length === 4)) return d;
  if (d.length < 6 || (gone && d.length === 6))
    return d.length === 4 ? `${d}-` : `${d.slice(0, 4)}-${d.slice(4)}`;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
}

/** What is typed on a number pad as a time: 0905 reads 09:05. */
export function timeTyped(text: string, before: string): string {
  const gone = before.endsWith(':') && text === before.slice(0, -1);
  const d = (gone ? text.slice(0, -1) : text).replace(/\D/g, '').slice(0, 4);
  if (d.length < 2 || (gone && d.length === 2)) return d;
  return `${d.slice(0, 2)}:${d.slice(2)}`;
}
/** 09:05 when the whole time is there and real, else null. */
export const parseTime = (text: string): string | null =>
  /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : null;

/** The clock's own time as HH:MM, and back, in the phone's time zone. */
export const timeFromPicker = (d: Date): string =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export const timeToPicker = (time: string): Date => {
  const [h, m] = time.split(':').map(Number) as [number, number];
  return new Date(2026, 0, 1, h, m);
};

/** The calendar's own day as YYYY-MM-DD, and back, in the phone's time zone. */
export const fromPicker = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const toPicker = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12);
};
