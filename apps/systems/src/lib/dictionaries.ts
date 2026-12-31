import type { Dictionaries } from '@manorg/app-native';
import { ko } from '../../../market-web/src/lib/i18n/ko';
import { ru } from '../../../market-web/src/lib/i18n/ru';
import { uz } from '../../../market-web/src/lib/i18n/uz';
import { ko as producerKo } from '../../../web/src/lib/i18n/ko';
import { ru as producerRu } from '../../../web/src/lib/i18n/ru';
import { uz as producerUz } from '../../../web/src/lib/i18n/uz';
import { OWN_TEXTS } from './own-texts';

const own = (l: 'ko' | 'uz' | 'ru') =>
  Object.fromEntries(Object.entries(OWN_TEXTS).map(([en, tr]) => [en, tr[l]]));

/** Both websites' words, plus the few only the phone app has. */
export const DICTS: Dictionaries = {
  ko: { ...producerKo, ...ko, ...own('ko') },
  uz: { ...producerUz, ...uz, ...own('uz') },
  ru: { ...producerRu, ...ru, ...own('ru') },
};
