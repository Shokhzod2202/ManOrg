import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { PublicCatalog } from '../../../components/public-catalog';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:3001';

interface Preview {
  supplier: { name: string; description: string | null; logoUrl: string | null };
  index: boolean;
}

/**
 * Decided 2026-12-10 (owner, CAT-7): the link card KakaoTalk and Telegram show (name, logo,
 * "Wholesale catalog"). Search engines index the page only when the distributor is listed in the
 * directory. This fetch is marked as a preview, so it is not counted as a view, and it passes on
 * the visitor's address so the rate limit counts the visitor, not this server.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const fallback: Metadata = { title: 'Wholesale catalog', robots: { index: false } };
  try {
    const h = await headers();
    const forwarded = h.get('x-forwarded-for');
    const res = await fetch(
      `${API_ORIGIN}/api/v1/public/catalog/${encodeURIComponent(token)}?preview=1`,
      { headers: forwarded ? { 'x-forwarded-for': forwarded } : {}, cache: 'no-store' },
    );
    if (!res.ok) return fallback;
    const d = (await res.json()) as Preview;
    const title = `${d.supplier.name} · Wholesale catalog`;
    const description = d.supplier.description ?? 'Wholesale catalog';
    return {
      title,
      description,
      robots: { index: d.index, follow: d.index },
      openGraph: {
        title,
        description,
        type: 'website',
        ...(d.supplier.logoUrl ? { images: [{ url: d.supplier.logoUrl }] } : {}),
      },
    };
  } catch {
    return fallback;
  }
}

export default async function CatalogPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicCatalog token={token} />;
}
