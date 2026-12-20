/**
 * A copy of apps/client-web/src/lib/directions.ts (the distributor's Map tab is HayPay's map,
 * decided 2026-12-20). Change both.
 *
 * Decided 2026-12-16 (owner): a store's page has KakaoMap and Naver Map buttons that open
 * directions to the store in that app. On a phone the app link is tried first; when the app does
 * not open (not installed), the map's website opens instead. On a computer the website opens.
 * HayPay's own map stays OpenFreeMap; these only hand the trip to the person's map app.
 */
export interface Place {
  name: string;
  latitude: number;
  longitude: number;
  address?: string | null;
  /** The place's own Naver Map page, when known: the website fallback opens it. */
  naverPage?: string | null;
}

export interface MapLinks {
  /** Opens the installed app, or nothing when it is not installed. */
  app: string;
  /** Works in any browser. */
  web: string;
}

/** Six decimals is about 10 cm: plenty, and keeps the links short. */
const fixed = (n: number) => n.toFixed(6);
/** Kakao's link format uses commas between its parts, so a comma in the name would break it. */
const label = (name: string) => name.replace(/,/g, ' ').trim() || 'Store';

/**
 * KakaoMap. The web link is Kakao's documented directions link (apis.map.kakao.com/web/guide,
 * "길찾기 바로가기"): /link/to/name,latitude,longitude.
 */
export function kakaoLinks(p: Place): MapLinks {
  const at = `${fixed(p.latitude)},${fixed(p.longitude)}`;
  return {
    app: `kakaomap://route?ep=${at}&by=PUBLICTRANSIT`,
    web: `https://map.kakao.com/link/to/${encodeURIComponent(label(p.name))},${at}`,
  };
}

/**
 * Naver Map. The app link opens public-transport directions (Naver asks for the calling app's
 * name). Without the app, Naver Map's website searches the store's address (or its name).
 */
export function naverLinks(p: Place, appName: string): MapLinks {
  const q = new URLSearchParams({
    dlat: fixed(p.latitude),
    dlng: fixed(p.longitude),
    dname: p.name,
    appname: appName,
  });
  return {
    app: `nmap://route/public?${q.toString()}`,
    web:
      p.naverPage ||
      `https://map.naver.com/p/search/${encodeURIComponent(p.address?.trim() || p.name)}`,
  };
}

/** A phone or tablet, where the map apps live. */
export function onPhone(ua: string): boolean {
  return /Android|iPhone|iPad|iPod/i.test(ua);
}
