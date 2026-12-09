'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** /app opens Scan, the screen used most. */
export default function AppHome() {
  const router = useRouter();
  useEffect(() => router.replace('/app/scan'), [router]);
  return null;
}
