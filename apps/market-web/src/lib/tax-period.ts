import { mark } from './i18n';

/** Decided 2026-12-29 (owner, issue 167): the days tax invoices are compared over. */
export const TAX_PERIODS = ['quarter', 'half', 'year'] as const;
export type TaxPeriod = (typeof TAX_PERIODS)[number];
export const TAX_PERIOD_LABEL: Record<TaxPeriod, string> = {
  quarter: mark('Quarter'),
  half: mark('Half year'),
  year: mark('Year'),
};
const MONTHS: Record<TaxPeriod, number> = { quarter: 3, half: 6, year: 12 };

/** The calendar period `today` falls in, moved `back` periods into the past. */
export function taxPeriod(today: string, kind: TaxPeriod, back = 0): { from: string; to: string } {
  const [year, month] = today.split('-').map(Number) as [number, number];
  const size = MONTHS[kind];
  const first = Math.floor((month - 1) / size) * size - back * size;
  const iso = (m: number, d: number) => new Date(Date.UTC(year, m, d)).toISOString().slice(0, 10);
  return { from: iso(first, 1), to: iso(first + size, 0) };
}
