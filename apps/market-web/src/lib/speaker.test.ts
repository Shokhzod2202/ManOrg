import { describe, expect, it } from 'vitest';
import { autostartFile, autostartOffFile, pickVoice, thankYou } from './speaker';

const EDGE = [
  { name: 'Microsoft David - English (United States)', lang: 'en-US' },
  { name: 'Microsoft AvaMultilingual Online (Natural) - English (United States)', lang: 'en-US' },
  { name: 'Microsoft Ava Online (Natural) - English (United States)', lang: 'en-US' },
  { name: 'Microsoft InJoon Online (Natural) - Korean (Korea)', lang: 'ko-KR' },
  { name: 'Microsoft SunHi Online (Natural) - Korean (Korea)', lang: 'ko-KR' },
  { name: 'Microsoft Sardor Online (Natural) - Uzbek (Uzbekistan)', lang: 'uz-UZ' },
  { name: 'Microsoft Madina Online (Natural) - Uzbek (Uzbekistan)', lang: 'uz-UZ' },
  { name: 'Microsoft Dmitry Online (Natural) - Russian (Russia)', lang: 'ru-RU' },
  { name: 'Microsoft Svetlana Online (Natural) - Russian (Russia)', lang: 'ru-RU' },
];
const CHROME = [
  { name: 'Google US English', lang: 'en-US' },
  { name: 'Google 한국의', lang: 'ko-KR' },
  { name: 'Google русский', lang: 'ru-RU' },
  { name: 'Google Türkçe', lang: 'tr-TR' },
];

describe('the thank-you', () => {
  it('says the owner’s sentence in each language', () => {
    expect(thankYou('en', 'Aziz', 12000)).toBe(
      'Thank you, Aziz, for your 12000 won payment. Your transfer is received.',
    );
    expect(thankYou('ko', '민수', 12000)).toBe(
      '민수님, 12000원 결제 감사합니다. 이체가 확인되었습니다.',
    );
    expect(thankYou('uz', 'Aziz', 12000)).toBe(
      "Rahmat, Aziz, 12000 vonlik to'lovingiz uchun. O'tkazmangiz qabul qilindi.",
    );
    expect(thankYou('ru', 'Азиз', 12000)).toBe(
      'Спасибо, Азиз, за оплату 12000 вон. Ваш перевод получен.',
    );
  });

  it('thanks without a name when there is none', () => {
    expect(thankYou('en', ' ', 5000)).toBe(
      'Thank you for your 5000 won payment. Your transfer is received.',
    );
  });
});

describe('the voice', () => {
  it('takes Edge’s soft natural voices, Madina for Uzbek', () => {
    expect(pickVoice(EDGE, 'en')?.name).toContain('AvaMultilingual');
    expect(pickVoice(EDGE, 'ko')?.name).toContain('SunHi');
    expect(pickVoice(EDGE, 'uz')?.name).toContain('Madina');
    expect(pickVoice(EDGE, 'ru')?.name).toContain('Svetlana');
  });

  it('never gives Uzbek a voice of another language', () => {
    expect(pickVoice(CHROME, 'uz')).toBeNull();
    expect(pickVoice(CHROME, 'ko')?.name).toBe('Google 한국의');
  });
});

describe('the auto start files', () => {
  it('adds a start file that opens the page in its own Edge window, allowed to speak', () => {
    const f = autostartFile('https://haydar.store/speaker/abc_DEF-123');
    expect(f).toContain('set "URL=https://haydar.store/speaker/abc_DEF-123"');
    expect(f).toContain('Start Menu\\Programs\\Startup');
    expect(f).toContain('--autoplay-policy=no-user-gesture-required');
    expect(f).toContain('--app="%URL%"');
    expect(f).toContain('%%LOCALAPPDATA%%\\HaydarSpeaker');
    expect(f.split('\r\n').length).toBeGreaterThan(5);
    expect(autostartOffFile()).toContain('del "%APPDATA%');
  });

  it('refuses a URL that could break out of the file', () => {
    for (const bad of [
      'https://x/a"&calc',
      'https://x/%PATH%',
      'javascript:alert(1)',
      'https://x/a b',
    ])
      expect(() => autostartFile(bad)).toThrow();
  });
});
