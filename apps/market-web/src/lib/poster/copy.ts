import { won } from '../format';
import { posterCopy, type Locale } from '../i18n';
import { STORE_BOT, type PosterBonus } from './model';

/**
 * Poster words in the poster's own language, which can differ from the app language.
 * The English text is the dictionary key, same as t().
 */
export interface PosterCopy {
  kicker: string;
  line1: string;
  line2: string;
  tagline: string;
  scan: string;
  fresh: string;
  steps: [string, string, string];
  scanChip: string;
  bonusPay: string | null;
  bonusGet: string | null;
  payChip: string;
  alertChip: string;
}

export function posterCopyFor(locale: Locale, bonus: PosterBonus | null): PosterCopy {
  // "For" is already the tasks legend (담당 / Mas'ul). The poster kicker is the same
  // English word with another meaning, so Korean and Uzbek use their own key.
  const kicker = locale === 'en' ? 'For' : posterCopy('For customers', locale);
  return {
    kicker,
    line1: posterCopy('Bank Transfers', locale),
    line2: posterCopy('& Coupons', locale),
    tagline: posterCopy('Shop from your phone. No queue, no cash needed.', locale),
    scan: posterCopy('SCAN ME', locale),
    fresh: posterCopy('★ NEW', locale),
    steps: [
      posterCopy('Point your camera', locale),
      posterCopy('Add your items', locale),
      posterCopy('Pay or transfer', locale),
    ],
    scanChip: posterCopy('Scan items with your phone', locale),
    bonusPay: bonus ? posterCopy('Bonus: pay {pay},', locale, { pay: won(bonus.pay) }) : null,
    bonusGet: bonus ? posterCopy('get {get}', locale, { get: won(bonus.get) }) : null,
    payChip: posterCopy('Pay by coupon or bank transfer', locale),
    alertChip: posterCopy('Alerts on Telegram {bot}', locale, { bot: STORE_BOT }),
  };
}
