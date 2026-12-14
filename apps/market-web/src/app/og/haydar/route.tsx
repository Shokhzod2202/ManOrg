import { OG_CACHE_CONTROL, GENERIC_DESCRIPTION, GENERIC_TITLE } from '../../../lib/catalog-og';
import { loadHaydarMark, renderCatalogPng } from '../../../lib/catalog-og-png';

/** Decided 2026-12-14 (owner): the picture for a catalog link that is missing or turned off. */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const mark = await loadHaydarMark();
  const bytes = await renderCatalogPng({
    headline: GENERIC_TITLE,
    detail: GENERIC_DESCRIPTION,
    monogram: null,
    logo: null,
    photos: [],
    mark,
  });
  return new Response(Buffer.from(bytes), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': OG_CACHE_CONTROL,
    },
  });
}
