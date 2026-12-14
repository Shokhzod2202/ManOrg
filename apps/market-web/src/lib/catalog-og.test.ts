import { describe, expect, it } from 'vitest';
import {
  catalogAbsolute,
  catalogBasePath,
  catalogDescription,
  catalogImageDetail,
  catalogMeta,
  catalogMonogram,
  catalogTitle,
  GENERIC_DESCRIPTION,
  GENERIC_TITLE,
  HAYDAR_ORIGIN,
  OG_CACHE_CONTROL,
  renderCatalogMeta,
  type CatalogCard,
} from './catalog-og';

const card: CatalogCard = {
  name: 'Asorty Group',
  productCount: 468,
  categories: ['Amira Milk', 'Assorty Sweets', 'Bakaleya'],
  logoUrl: null,
  photos: [],
  version: '1734134400000',
  index: false,
};

describe('catalog link preview', () => {
  it('titles a live catalog "Smart Catalog of {name}"', () => {
    const meta = catalogMeta(card, 'og-preview-sample', '');
    expect(meta.title).toBe('Smart Catalog of Asorty Group');
    expect(meta.description).toBe(
      'Wholesale catalog · 468 products · Amira Milk, Assorty Sweets, Bakaleya',
    );
    expect(meta.generic).toBe(false);
    expect(meta.imageAlt).toBe(meta.title);
    const html = renderCatalogMeta(meta);
    expect(html).toContain('<title>Smart Catalog of Asorty Group</title>');
    expect(html).toContain('property="og:title" content="Smart Catalog of Asorty Group"');
    expect(html).toContain('name="twitter:title" content="Smart Catalog of Asorty Group"');
    expect(html).toContain('property="og:site_name" content="Haydar"');
    expect(html).toContain('property="og:type" content="website"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html).toContain('property="og:image:width" content="1200"');
    expect(html).toContain('property="og:image:height" content="630"');
    expect(html).toContain(`content="${HAYDAR_ORIGIN}/c/og-preview-sample"`);
    expect(html).toContain(`content="${HAYDAR_ORIGIN}/c/og-preview-sample/og?v=1734134400000"`);
    expect(html).toContain('property="og:image:alt" content="Smart Catalog of Asorty Group"');
  });

  it('uses a generic Haydar preview when the link is missing or off', () => {
    const meta = catalogMeta(null, 'turned-off-token', '');
    expect(meta.title).toBe(GENERIC_TITLE);
    expect(meta.description).toBe(GENERIC_DESCRIPTION);
    expect(meta.generic).toBe(true);
    expect(meta.robots).toBe('noindex, nofollow');
    const html = renderCatalogMeta(meta);
    expect(html).toContain('<title>Haydar</title>');
    expect(html).toContain(`content="${HAYDAR_ORIGIN}/og/haydar"`);
    expect(html).not.toContain('Asorty');
    expect(html).not.toContain('turned-off-token/og');
    expect(html).not.toContain('Wholesale catalog ·');
  });

  it('builds absolute URLs and adds the base path once', () => {
    expect(catalogBasePath({})).toBe('');
    expect(catalogBasePath({ NEXT_PUBLIC_BASE_PATH: '/store' })).toBe('/store');
    expect(catalogBasePath({ __NEXT_ROUTER_BASEPATH: '/store/' })).toBe('/store');
    expect(catalogBasePath({ NEXT_PUBLIC_BASE_PATH: 'store' })).toBe('/store');
    expect(
      catalogBasePath({ NEXT_PUBLIC_BASE_PATH: '/store', __NEXT_ROUTER_BASEPATH: '/other' }),
    ).toBe('/store');
    expect(catalogAbsolute('/c/abc', '')).toBe('https://haydar.store/c/abc');
    expect(catalogAbsolute('/c/abc', '/store')).toBe('https://haydar.store/store/c/abc');
    expect(catalogAbsolute('/store/c/abc', '/store')).toBe('https://haydar.store/store/c/abc');
    const meta = catalogMeta(card, 'tok en', '/store');
    expect(meta.url).toBe('https://haydar.store/store/c/tok%20en');
    expect(meta.image).toBe('https://haydar.store/store/c/tok%20en/og?v=1734134400000');
    expect(catalogMeta(null, 'tok', '/store').image).toBe('https://haydar.store/store/og/haydar');
  });

  it('formats one product, drops categories that do not fit, and keeps a Cyrillic name', () => {
    expect(catalogDescription(1, [])).toBe('Wholesale catalog · 1 product');
    expect(catalogDescription(0, ['Grains'])).toBe('Wholesale catalog · 0 products · Grains');
    const long = '가'.repeat(200);
    const cut = catalogDescription(468, [long, 'Still here']);
    expect(cut.length).toBeLessThanOrEqual(180);
    expect(cut).toBe('Wholesale catalog · 468 products');
    expect(cut).not.toContain('Still here');
    const name = 'Ассорти Гурӯҳ';
    expect(catalogTitle(name)).toBe(`Smart Catalog of ${name}`);
    const cyr = catalogMeta({ ...card, name, categories: ['Молоко', 'Ширинликлар'] }, 'cyr', '');
    expect(cyr.title).toBe('Smart Catalog of Ассорти Гурӯҳ');
    expect(cyr.description).toContain('Молоко, Ширинликлар');
    expect(renderCatalogMeta(cyr)).toContain('Smart Catalog of Ассорти Гурӯҳ');
  });

  it('keeps Uzbek letters in the monogram and the image line', () => {
    expect(catalogMonogram('Oʻzbekcha Doʻkon')).toBe('OD');
    expect(catalogMonogram('아소르티')).toBe('아소');
    expect(catalogMonogram('Asorty Group')).toBe('AG');
    expect(catalogImageDetail(468, ['Amira Milk', 'Assorty Sweets', 'Bakaleya'])).toBe(
      '468 products · Amira Milk, Assorty Sweets, Bakaleya',
    );
  });

  it('escapes a name that contains markup', () => {
    const html = renderCatalogMeta(catalogMeta({ ...card, name: 'A & B <"Group">' }, 't', ''));
    expect(html).toContain('Smart Catalog of A &amp; B &lt;&quot;Group&quot;&gt;');
    expect(html).not.toContain('<"Group">');
  });

  it('caches the picture for chats and for the CDN', () => {
    expect(OG_CACHE_CONTROL).toContain('public');
    expect(OG_CACHE_CONTROL).toContain('max-age=');
    expect(OG_CACHE_CONTROL).toContain('s-maxage=');
    expect(OG_CACHE_CONTROL).toContain('stale-while-revalidate=');
  });
});
