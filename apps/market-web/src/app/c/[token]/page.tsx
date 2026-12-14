import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { PublicCatalog } from '../../../components/public-catalog';
import { catalogMeta, catalogMetadata, fetchCatalogCard } from '../../../lib/catalog-og';

/**
 * Decided 2026-12-10 (owner, CAT-7) and 2026-12-14: the link card Telegram, KakaoTalk and WhatsApp
 * show. The title is "Smart Catalog of {organization}". Search engines index the page only when
 * the distributor is listed in the directory. The card fetch is not counted as a view, and it
 * passes on the visitor's address so the rate limit counts the visitor, not this server. A wrong
 * or turned-off link gets a generic Haydar card.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const h = await headers();
  const card = await fetchCatalogCard(token, h.get('x-forwarded-for'));
  return catalogMetadata(catalogMeta(card, token));
}

export default async function CatalogPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicCatalog token={token} />;
}
