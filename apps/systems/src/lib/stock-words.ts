import { countKey, dayMonth, grouped, t } from '@manorg/app-native';
import type { StatusItem } from '../shared';
import { dayText } from './days';

/** How fast an item goes and how long it lasts. */
export function paceLine(s: StatusItem | undefined, salesDays: number): string | null {
  if (!s) return null;
  if (s.state === 'not_selling') return t('not sold in {n} days', { n: salesDays });
  if (s.perDay <= 0) return null;
  const pace = t('sells {n} a day', { n: String(s.perDay) });
  if (s.state === 'out') return pace;
  const left = s.daysLeft ?? 0;
  return `${pace} · ${left === 1 ? t('about 1 day left') : t('about {n} days left', { n: left })}`;
}

/** "120 items in stock", "120 items in stock, 3,410 units" */
export const inStockLine = (items: number, units?: number): string => {
  const line = t(countKey(items, 'item in stock', 'items in stock'), { n: grouped(items) });
  if (units === undefined) return line;
  return `${line}, ${t(countKey(units, 'unit'), { n: grouped(units) })}`;
};

/** "Expired · -3", "Today" or "4 days left". */
export const daysLeftLabel = (days: number): string =>
  days < 0
    ? t('Expired · {n}', { n: days })
    : days === 0
      ? t('Today')
      : t('{n} days left', { n: days });

/** Names a batch by its expiry date. */
export const batchLine = (expiresOn: string, expired: boolean): string =>
  expired
    ? t('This batch expired on {date}', { date: dayText(expiresOn) })
    : t('Batch expires {date}', { date: dayText(expiresOn) });

export const shortDay = (day: string): string => dayMonth(`${day.slice(0, 10)}T03:00:00Z`);
