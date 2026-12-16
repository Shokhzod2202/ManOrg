import { Injectable } from '@nestjs/common';
import { env } from '../config/env';

/** Where an address is, or why it could not be placed. */
export type GeocodeResult =
  | { status: 'found'; latitude: number; longitude: number }
  | { status: 'not_found' }
  | { status: 'unavailable' };

/**
 * Decided 2026-12-16 (owner): places are set from the business address, not typed coordinates.
 * The address goes to Kakao's Local API (address search), which reads Korean road and lot
 * addresses. Without KAKAO_REST_API_KEY, or when Kakao cannot be reached, the result is
 * `unavailable` and nothing changes. The key is sent in a header and never logged.
 */
@Injectable()
export class GeocodeService {
  private readonly config = env();

  async find(address: string): Promise<GeocodeResult> {
    const key = this.config.KAKAO_REST_API_KEY;
    const query = address.trim();
    if (!key) return { status: 'unavailable' };
    if (query === '') return { status: 'not_found' };
    const url = `${this.config.KAKAO_LOCAL_API_URL}/v2/local/search/address.json?size=1&query=${encodeURIComponent(query)}`;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { Authorization: `KakaoAK ${key}` },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      return { status: 'unavailable' };
    }
    if (!res.ok) return { status: 'unavailable' };
    const data = (await res.json().catch(() => null)) as {
      documents?: { x?: string; y?: string }[];
    } | null;
    const first = data?.documents?.[0];
    const latitude = Number(first?.y);
    const longitude = Number(first?.x);
    if (
      !first ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    )
      return { status: 'not_found' };
    return {
      status: 'found',
      latitude: Math.round(latitude * 1e6) / 1e6,
      longitude: Math.round(longitude * 1e6) / 1e6,
    };
  }
}
