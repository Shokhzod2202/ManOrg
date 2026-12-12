import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { setLocale } from '../lib/i18n';
import { JoinPoster } from './join-poster';

vi.mock('./join-poster.css', () => ({}));

const join = 'https://haydar.store/client/join/store-1/secret-token';

describe('join poster language menu', () => {
  it('sits beside Download PDF, lists the three languages, and starts on the app language', () => {
    setLocale('ko');
    const html = renderToStaticMarkup(<JoinPoster joinUrl={join} storeName="Shohona" />);
    const language = html.indexOf('data-testid="poster-language"');
    const download = html.indexOf('data-testid="poster-download"');
    expect(language).toBeGreaterThan(-1);
    expect(download).toBeGreaterThan(language);
    expect(html).toContain('>English<');
    expect(html).toContain('>한국어<');
    expect(html).toContain('>Oʻzbekcha<');
    expect(html).toContain('data-poster-locale="ko"');
    expect(html).toContain('계좌이체와');
    expect(html).toContain('PDF 다운로드');
    expect(html).not.toContain('secret-token');
    expect(html).toContain('haydar.store');

    setLocale('uz');
    const uzbek = renderToStaticMarkup(<JoinPoster joinUrl={join} storeName="Shohona" />);
    expect(uzbek).toContain('data-poster-locale="uz"');
    expect(uzbek).toContain('O\u2018tkazmalar');
    expect(uzbek).toContain('PDF yuklab olish');

    setLocale('en');
    const english = renderToStaticMarkup(<JoinPoster joinUrl={join} storeName="Shohona" />);
    expect(english).toContain('data-poster-locale="en"');
    expect(english).toContain('Bank Transfers');
    expect(english).toContain('>Download PDF<');
  });
});
