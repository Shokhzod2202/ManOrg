import {
  catalogImageDetail,
  catalogMonogram,
  catalogTitle,
  fetchCatalogCard,
  GENERIC_DESCRIPTION,
  GENERIC_TITLE,
  OG_CACHE_CONTROL,
} from '../../../../lib/catalog-og';
import { loadHaydarMark, renderCatalogPng } from '../../../../lib/catalog-og-png';
import { fetchOgImages } from '../../../../lib/og-images';

/**
 * Decided 2026-12-14 (owner): the picture on the catalog link card. `?v=` is the catalog's
 * latest change, so a chat that cached an older picture asks for this one. A wrong or turned-off
 * link draws the generic Haydar card and names no organization.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function png(bytes: Uint8Array): Response {
  return new Response(Buffer.from(bytes), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': OG_CACHE_CONTROL,
    },
  });
}

async function generic(): Promise<Response> {
  const mark = await loadHaydarMark();
  const bytes = await renderCatalogPng({
    headline: GENERIC_TITLE,
    detail: GENERIC_DESCRIPTION,
    monogram: null,
    logo: null,
    photos: [],
    mark,
  });
  return png(bytes);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await context.params;
  const card = await fetchCatalogCard(token, request.headers.get('x-forwarded-for'));
  if (!card) return generic();
  const mark = await loadHaydarMark();
  const [logo, photos] = await Promise.all([
    card.logoUrl
      ? fetchOgImages([card.logoUrl]).then((xs) => xs[0] ?? null)
      : Promise.resolve(null),
    fetchOgImages(card.photos),
  ]);
  const bytes = await renderCatalogPng({
    headline: catalogTitle(card.name),
    detail: catalogImageDetail(card.productCount, card.categories),
    monogram: catalogMonogram(card.name),
    logo,
    photos,
    mark,
  });
  return png(bytes);
}
