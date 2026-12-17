import { describe, expect, it } from 'vitest';
import { kakaoLinks, naverLinks, onPhone } from './directions';

const shop = {
  name: 'SHOHONA HALAL MART',
  latitude: 37.4563,
  longitude: 126.7052,
  address: '인천광역시 미추홀구 인하로 99, 102호',
};

describe('directions to a store (decided 2026-12-16)', () => {
  it('opens KakaoMap directions, with Kakao’s documented web link as the fallback', () => {
    const k = kakaoLinks(shop);
    expect(k.app).toBe('kakaomap://route?ep=37.456300,126.705200&by=PUBLICTRANSIT');
    expect(k.web).toBe('https://map.kakao.com/link/to/SHOHONA%20HALAL%20MART,37.456300,126.705200');
  });

  it('keeps a comma in the name from breaking Kakao’s link', () => {
    expect(kakaoLinks({ ...shop, name: 'Mart, Incheon' }).web).toContain(
      '/link/to/Mart%20%20Incheon,',
    );
  });

  it('opens Naver Map directions, and searches the address on the web', () => {
    const n = naverLinks(shop, 'haypay.example');
    expect(n.app).toBe(
      'nmap://route/public?dlat=37.456300&dlng=126.705200&dname=SHOHONA+HALAL+MART&appname=haypay.example',
    );
    expect(n.web).toBe(`https://map.naver.com/p/search/${encodeURIComponent(shop.address)}`);
    expect(naverLinks({ ...shop, address: null }, 'x').web).toBe(
      'https://map.naver.com/p/search/SHOHONA%20HALAL%20MART',
    );
  });

  it('opens the place’s own Naver page on the web when it is known', () => {
    expect(naverLinks({ ...shop, naverPage: 'https://naver.me/FoEjYBtO' }, 'x').web).toBe(
      'https://naver.me/FoEjYBtO',
    );
  });

  it('tries the apps only on phones', () => {
    expect(onPhone('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe(true);
    expect(onPhone('Mozilla/5.0 (Linux; Android 15; SM-S928N)')).toBe(true);
    expect(onPhone('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(false);
  });
});
