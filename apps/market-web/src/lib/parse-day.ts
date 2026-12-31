/**
 * A date typed as text ("2026-12-31", "2026.12.31", "2026/12/31" or "20261231"), as YYYY-MM-DD.
 * Null when it is not a real day.
 */
export function parseDay(text: string): string | null {
  const v = text.trim();
  const m =
    v.match(/^(\d{4})[-./ ](\d{1,2})[-./ ](\d{1,2})$/) ?? v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d)
    return null;
  return date.toISOString().slice(0, 10);
}
