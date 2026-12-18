import type { Metadata } from 'next';
import { TransferSpeaker } from '../../../components/transfer-speaker';

/** Decided 2026-12-18 (owner): a store's transfer speaker link is private, so search engines skip it. */
export const metadata: Metadata = { title: 'Speaker', robots: { index: false, follow: false } };

export default async function SpeakerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TransferSpeaker token={token} />;
}
