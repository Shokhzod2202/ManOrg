import { t, won } from '@manorg/app-native';
import type { Terms } from '../shared';
import { weekdayName } from './shift-text';

/** "Tue, Fri · order by 15:00, 2 days before · minimum ₩150,000" */
export function termsText(terms: Terms): string {
  const text = t('{days} · order by {time}, {before}', {
    days: terms.deliveryWeekdays.length
      ? terms.deliveryWeekdays.map(weekdayName).join(', ')
      : t('Any day'),
    time: terms.cutoffTime,
    before:
      terms.cutoffDaysBefore === 0
        ? t('the same day')
        : terms.cutoffDaysBefore === 1
          ? t('the day before')
          : t('{n} days before', { n: terms.cutoffDaysBefore }),
  });
  return terms.minOrderValue
    ? `${text} · ${t('minimum {amount}', { amount: won(terms.minOrderValue) })}`
    : text;
}
