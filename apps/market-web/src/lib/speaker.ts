/**
 * Decided 2026-12-18 (owner): the transfer speaker. A page on a store computer thanks each
 * customer aloud, in the customer's own app language, when their bank transfer is received, and
 * reads the store's notices in between, in a soft natural voice.
 *
 * Voices come from the browser. Microsoft Edge has natural (neural) voices for all four
 * languages, including a native Uzbek voice (Madina), free and with no key. Other browsers often
 * have no Uzbek voice at all; then Uzbek is never read by a voice of another language (that is
 * the "broken Uzbek" the owner ruled out): the thank-you is said in English and the page shows
 * a warning to open it in Edge.
 */
export const SPEAKER_LOCALES = ['en', 'ko', 'uz', 'ru'] as const;
export type SpeakerLocale = (typeof SPEAKER_LOCALES)[number];

/** The thank-you, word for word as the owner wrote it in English, in each language. */
export function thankYou(locale: SpeakerLocale, firstName: string, amount: number): string {
  const n = String(Math.round(amount));
  const name = firstName.trim();
  switch (locale) {
    case 'ko':
      return name
        ? `${name}님, ${n}원 결제 감사합니다. 이체가 확인되었습니다.`
        : `${n}원 결제 감사합니다. 이체가 확인되었습니다.`;
    case 'uz':
      return name
        ? `Rahmat, ${name}, ${n} vonlik to'lovingiz uchun. O'tkazmangiz qabul qilindi.`
        : `${n} vonlik to'lovingiz uchun rahmat. O'tkazmangiz qabul qilindi.`;
    case 'ru':
      return name
        ? `Спасибо, ${name}, за оплату ${n} вон. Ваш перевод получен.`
        : `Спасибо за оплату ${n} вон. Ваш перевод получен.`;
    default:
      return name
        ? `Thank you, ${name}, for your ${n} won payment. Your transfer is received.`
        : `Thank you for your ${n} won payment. Your transfer is received.`;
  }
}

/** A sample line for the Test button. */
export const SAMPLE: Record<SpeakerLocale, string> = {
  en: thankYou('en', 'Aziz', 12000),
  ko: thankYou('ko', '민수', 12000),
  uz: thankYou('uz', 'Aziz', 12000),
  ru: thankYou('ru', 'Азиз', 12000),
};

export interface VoiceLike {
  name: string;
  lang: string;
  localService?: boolean;
}

/** Soft female natural voices first, as Edge names them. */
const PREFERRED: Record<SpeakerLocale, string[]> = {
  en: ['Ava', 'Emma', 'Jenny', 'Aria', 'Michelle'],
  ko: ['SunHi', 'Seoyeon', 'JiMin'],
  uz: ['Madina', 'Sardor'],
  ru: ['Svetlana', 'Dariya', 'Ekaterina'],
};

const langOf = (v: VoiceLike) => v.lang.toLowerCase().replace('_', '-');

/**
 * The voice for a language: a preferred natural voice, then any natural voice, then any voice of
 * that language. Uzbek takes only an Uzbek (uz) voice. null when the browser has none.
 */
export function pickVoice<V extends VoiceLike>(voices: V[], locale: SpeakerLocale): V | null {
  const own = voices.filter((v) => langOf(v) === locale || langOf(v).startsWith(`${locale}-`));
  if (!own.length) return null;
  const natural = (v: V) => /natural|neural|online/i.test(v.name);
  for (const want of PREFERRED[locale]) {
    const hit = own.find((v) => v.name.includes(want) && natural(v));
    if (hit) return hit;
  }
  for (const want of PREFERRED[locale]) {
    const hit = own.find((v) => v.name.includes(want));
    if (hit) return hit;
  }
  return own.find(natural) ?? own[0]!;
}

/** True when the voice is a natural (neural) one, which sounds soft and human. */
export const isNatural = (v: VoiceLike) => /natural|neural/i.test(v.name);

/** How soft the voice speaks: a little slower than normal, normal pitch, not full volume. */
export const SOFT = { rate: 0.92, pitch: 1, volume: 0.9 } as const;

/**
 * The Windows file that turns auto start on: run once, it puts a small start file in the user's
 * Startup folder and opens the speaker now. At every sign-in Windows runs it, and it opens the
 * page in its own Microsoft Edge window that may speak without a tap first. Its own profile
 * (HaydarSpeaker) keeps it apart from the user's browser, so the settings always apply.
 */
export function autostartFile(url: string): string {
  if (!/^https?:\/\/[^\s"%&^|<>]+$/.test(url)) throw new Error('Bad speaker URL');
  return [
    '@echo off',
    'rem Haydar transfer speaker: turns auto start on for this Windows user.',
    `set "URL=${url}"`,
    'set "STARTUP=%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup"',
    '> "%STARTUP%\\Haydar Speaker.cmd" (',
    '  echo @echo off',
    '  echo start "" msedge --new-window --autoplay-policy=no-user-gesture-required --user-data-dir="%%LOCALAPPDATA%%\\HaydarSpeaker" --app="%URL%"',
    ')',
    'start "" "%STARTUP%\\Haydar Speaker.cmd"',
    'echo.',
    'echo Auto start is on. The speaker opens every time this computer starts.',
    'echo To turn it off, run "Haydar Speaker - auto start off.cmd".',
    'pause',
    '',
  ].join('\r\n');
}

/** The Windows file that turns auto start off again. */
export function autostartOffFile(): string {
  return [
    '@echo off',
    'rem Haydar transfer speaker: turns auto start off for this Windows user.',
    'del "%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\Haydar Speaker.cmd" 2>nul',
    'echo Auto start is off.',
    'pause',
    '',
  ].join('\r\n');
}
