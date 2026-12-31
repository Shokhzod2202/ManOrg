import type { Locale } from '@manorg/app-native';

/** Units of money in each language, largest first. The iPhone's own engine cannot shorten sums. */
const UNITS: Record<Locale, [number, string][]> = {
  en: [
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ],
  ko: [
    [1e8, '억'],
    [1e4, '만'],
  ],
  uz: [
    [1e9, ' mlrd'],
    [1e6, ' mln'],
    [1e3, ' ming'],
  ],
  ru: [
    [1e9, ' млрд'],
    [1e6, ' млн'],
    [1e3, ' тыс.'],
  ],
};

/** Money short enough for half a phone: ₩1.1M, ₩1109만. The full sum is in the open tile. */
export function shortWon(n: number, l: Locale): string {
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  for (const [size, word] of UNITS[l]) {
    if (abs < size) continue;
    const v = abs / size;
    const text = v < 100 ? String(Math.round(v * 10) / 10) : String(Math.round(v));
    return `${sign}₩${l === 'ru' || l === 'uz' ? text.replace('.', ',') : text}${word}`;
  }
  return `${sign}₩${abs}`;
}
