import { shortDate, won } from './format';
import { t } from './i18n';
import { type Notice, noticeWords } from './notice-words';

export { type Notice, pageOf } from './notice-words';

/** When a fresh notice arrives (the banner), the bell and Today read their lists again. */
export const NOTICE_EVENT = 'haydar:notice';

/** The words for a notice; the phone app says the same (`notice-words.ts`). */
export const textOf = (n: Notice, member: boolean): string =>
  noticeWords(n, member, { t, won, shortDate });
