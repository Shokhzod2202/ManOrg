/**
 * Decided 2026-12-30: the day's stops handed to KakaoMap for real roads and traffic. Kakao's
 * documented link (apis.map.kakao.com/web/guide, "길찾기 바로가기") takes a start, up to five places
 * on the way and an end, so a longer route becomes several links, each starting where the one
 * before ended.
 */
export interface Spot {
  name: string;
  latitude: number;
  longitude: number;
}
/** Places on the way plus the end. */
const STOPS_A_LINK = 6;

// A comma or slash in a name would break the link.
const part = (s: Spot) =>
  `${encodeURIComponent(s.name.replace(/[,/]/g, ' ').trim() || 'Store')},${s.latitude.toFixed(6)},${s.longitude.toFixed(6)}`;

/** Without a start, the first stop is where the driver already goes to: its own link comes first. */
export function kakaoRoute(
  start: Spot | null,
  stops: Spot[],
): { from: number; to: number; href: string }[] {
  const out: { from: number; to: number; href: string }[] = [];
  let at = start;
  let i = 0;
  if (!at && stops[0]) {
    out.push({ from: 1, to: 1, href: kakaoTo(stops[0]) });
    at = stops[0];
    i = 1;
  }
  for (; at && i < stops.length; i += STOPS_A_LINK) {
    const some = stops.slice(i, i + STOPS_A_LINK);
    out.push({
      from: i + 1,
      to: i + some.length,
      href: `https://map.kakao.com/link/by/car/${[at, ...some].map(part).join('/')}`,
    });
    at = some[some.length - 1]!;
  }
  return out;
}

/** From where the phone is to one stop. */
export const kakaoTo = (s: Spot) => `https://map.kakao.com/link/to/${part(s)}`;
/** A store without a place on the map: its address, or its name, looked up. */
export const kakaoSearch = (q: string) =>
  `https://map.kakao.com/link/search/${encodeURIComponent(q)}`;
