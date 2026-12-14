import type { Metadata } from 'next';

/**
 * Decided 2026-12-14 (owner): tags for the public catalog link, read by Telegram, KakaoTalk and
 * WhatsApp without JavaScript or an account. The title is "Smart Catalog of {organization}".
 * A missing card (wrong, expired or turned-off link, or the API did not answer) is a generic
 * Haydar preview and names no organization.
 *
 * The app's base path is read here, not from `lib/base-path.ts`. Production's copy of that file
 * has diverged; this checks the same two sources (NEXT_PUBLIC_BASE_PATH, then Next's own
 * base path) so a link stays absolute on https://haydar.store either way.
 */

export const HAYDAR_ORIGIN = 'https://haydar.store';
export const GENERIC_TITLE = 'Haydar';
export const GENERIC_DESCRIPTION = 'Wholesale catalogs for stores.';
/** What chats keep. A changed catalog gets a new `v`, so this can stay cached. */
export const OG_CACHE_CONTROL = 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400';
const DESCRIPTION_MAX = 180;
const TITLE_MAX = 120;

export interface CatalogCard {
  name: string;
  productCount: number;
  categories: string[];
  logoUrl: string | null;
  photos: string[];
  version: string;
  index: boolean;
}

export interface CatalogMeta {
  title: string;
  description: string;
  robots: string;
  url: string;
  image: string;
  imageAlt: string;
  generic: boolean;
}

type BaseEnv = { NEXT_PUBLIC_BASE_PATH?: string; __NEXT_ROUTER_BASEPATH?: string };

/** '' locally, '/store' when the store app is served under that path. */
export function catalogBasePath(env?: BaseEnv): string {
  const source = env ?? {
    NEXT_PUBLIC_BASE_PATH: process.env.NEXT_PUBLIC_BASE_PATH,
    __NEXT_ROUTER_BASEPATH: process.env.__NEXT_ROUTER_BASEPATH,
  };
  const raw = (source.NEXT_PUBLIC_BASE_PATH ?? source.__NEXT_ROUTER_BASEPATH ?? '').trim();
  if (!raw || raw === '/') return '';
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  return withSlash.replace(/\/$/, '');
}

/** An absolute https://haydar.store URL, with the base path in front once. */
export function catalogAbsolute(path: string, base = catalogBasePath()): string {
  const p = path.startsWith('/') ? path : `/${path}`;
  const prefixed = !base || p === base || p.startsWith(`${base}/`) ? p : `${base}${p}`;
  return `${HAYDAR_ORIGIN}${prefixed}`;
}

export function catalogTitle(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim();
  const title = `Smart Catalog of ${clean}`;
  if (title.length <= TITLE_MAX) return title;
  return `${title.slice(0, TITLE_MAX - 1).trimEnd()}…`;
}

/**
 * "Wholesale catalog · 468 products · Amira Milk, Assorty Sweets, Bakaleya".
 * Categories drop off the end once the line would pass 180 characters.
 */
export function catalogDescription(productCount: number, categories: string[]): string {
  const n = Number.isFinite(productCount) ? Math.max(0, Math.floor(productCount)) : 0;
  const head = `Wholesale catalog · ${n} ${n === 1 ? 'product' : 'products'}`;
  const names: string[] = [];
  for (const raw of categories) {
    const name = raw.replace(/\s+/g, ' ').trim();
    if (!name || names.length >= 3) continue;
    const next = `${head} · ${[...names, name].join(', ')}`;
    if (next.length > DESCRIPTION_MAX) break;
    names.push(name);
  }
  return names.length ? `${head} · ${names.join(', ')}` : head;
}

/** The line under the headline on the picture: count, then the same categories. */
export function catalogImageDetail(productCount: number, categories: string[]): string {
  const desc = catalogDescription(productCount, categories);
  const line = desc.replace(/^Wholesale catalog · /, '');
  return line.length <= 90 ? line : `${line.slice(0, 89).trimEnd()}…`;
}

/** First letters, so a catalog with no logo still has a mark. Keeps Cyrillic and Hangul. */
export function catalogMonogram(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => [...w]);
  if (!words.length || !words[0]?.length) return 'H';
  if (words.length === 1) return words[0].slice(0, 2).join('').toUpperCase();
  const a = words[0][0] ?? '';
  const b = words[1]?.[0] ?? '';
  return `${a}${b}`.toUpperCase();
}

export function catalogPageUrl(token: string, base = catalogBasePath()): string {
  return catalogAbsolute(`/c/${encodeURIComponent(token)}`, base);
}

export function catalogImageUrl(token: string, version: string, base = catalogBasePath()): string {
  const v = encodeURIComponent(version || '0');
  return catalogAbsolute(`/c/${encodeURIComponent(token)}/og?v=${v}`, base);
}

export function genericImageUrl(base = catalogBasePath()): string {
  return catalogAbsolute('/og/haydar', base);
}

export function catalogMeta(
  card: CatalogCard | null,
  token: string,
  base = catalogBasePath(),
): CatalogMeta {
  const url = catalogPageUrl(token, base);
  if (!card) {
    return {
      title: GENERIC_TITLE,
      description: GENERIC_DESCRIPTION,
      robots: 'noindex, nofollow',
      url,
      image: genericImageUrl(base),
      imageAlt: GENERIC_TITLE,
      generic: true,
    };
  }
  const title = catalogTitle(card.name);
  return {
    title,
    description: catalogDescription(card.productCount, card.categories),
    robots: card.index ? 'index, follow' : 'noindex, nofollow',
    url,
    image: catalogImageUrl(token, card.version, base),
    imageAlt: title,
    generic: false,
  };
}

/** The tags Next writes from {@link catalogMetadata}. Kept in one place so a test can show them. */
export function renderCatalogMeta(meta: CatalogMeta): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = [
    `<title>${esc(meta.title)}</title>`,
    `<meta name="description" content="${esc(meta.description)}" />`,
    `<meta name="robots" content="${esc(meta.robots)}" />`,
    `<meta property="og:title" content="${esc(meta.title)}" />`,
    `<meta property="og:description" content="${esc(meta.description)}" />`,
    `<meta property="og:url" content="${esc(meta.url)}" />`,
    `<meta property="og:site_name" content="Haydar" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:image" content="${esc(meta.image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(meta.imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(meta.title)}" />`,
    `<meta name="twitter:description" content="${esc(meta.description)}" />`,
    `<meta name="twitter:image" content="${esc(meta.image)}" />`,
  ];
  return lines.join('\n');
}

export function catalogMetadata(meta: CatalogMeta): Metadata {
  return {
    title: { absolute: meta.title },
    description: meta.description,
    robots: meta.robots,
    openGraph: {
      title: meta.title,
      description: meta.description,
      url: meta.url,
      siteName: 'Haydar',
      type: 'website',
      images: [{ url: meta.image, width: 1200, height: 630, alt: meta.imageAlt }],
    },
    twitter: {
      card: 'summary_large_image',
      title: meta.title,
      description: meta.description,
      images: [meta.image],
    },
  };
}

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:3001';

/** The card endpoint. Null when the link is missing, off, or the API did not answer. */
export async function fetchCatalogCard(
  token: string,
  forwardedFor: string | null,
): Promise<CatalogCard | null> {
  try {
    const res = await fetch(
      `${API_ORIGIN}/api/v1/public/catalog/${encodeURIComponent(token)}/card`,
      {
        headers: forwardedFor ? { 'x-forwarded-for': forwardedFor } : {},
        cache: 'no-store',
        signal: AbortSignal.timeout(2500),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<CatalogCard>;
    if (!data || typeof data.name !== 'string' || typeof data.productCount !== 'number')
      return null;
    return {
      name: data.name,
      productCount: data.productCount,
      categories: Array.isArray(data.categories)
        ? data.categories.filter((c): c is string => typeof c === 'string')
        : [],
      logoUrl: typeof data.logoUrl === 'string' ? data.logoUrl : null,
      photos: Array.isArray(data.photos)
        ? data.photos.filter((p): p is string => typeof p === 'string').slice(0, 6)
        : [],
      version: typeof data.version === 'string' && data.version ? data.version : '0',
      index: data.index === true,
    };
  } catch {
    return null;
  }
}
