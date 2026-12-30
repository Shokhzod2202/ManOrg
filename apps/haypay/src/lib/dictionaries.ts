import type { Dictionaries } from '@manorg/app-native';
import { ko } from '../../../client-web/src/lib/i18n/ko';
import { ru } from '../../../client-web/src/lib/i18n/ru';
import { uz } from '../../../client-web/src/lib/i18n/uz';
import { OWN_TEXTS } from './own-texts';

const own = (l: 'ko' | 'uz' | 'ru') =>
  Object.fromEntries(Object.entries(OWN_TEXTS).map(([en, tr]) => [en, tr[l]]));

/** The website's words, plus the few only the phone app has. */
export const DICTS: Dictionaries = {
  ko: { ...ko, ...own('ko') },
  uz: { ...uz, ...own('uz') },
  ru: { ...ru, ...own('ru') },
};
