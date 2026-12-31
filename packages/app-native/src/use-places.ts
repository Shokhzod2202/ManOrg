import { useEffect, useState } from 'react';
import type { HalalPlace, HalalPlaces } from './halal-places';
import halal from '../../../apps/client-web/public/halal-places.json';
import mosques from '../../../apps/client-web/public/mosques.json';
import { app } from './setup';

/**
 * Halal shops, restaurants and mosques. The app carries the list it was built with, so the map is
 * never empty, and takes the website's newer one once per start.
 */
const both = (h: HalalPlaces, m: HalalPlaces): HalalPlace[] => [
  ...h.places,
  ...m.places.map((p) => ({ ...p, kind: 'mosque' as const })),
];
let known = both(halal as unknown as HalalPlaces, mosques as unknown as HalalPlaces);
let asked: Promise<void> | null = null;

async function newer(): Promise<void> {
  const read = async (file: string): Promise<HalalPlaces> => {
    const r = await fetch(`${app().origin}/client/${file}`);
    const d = r.ok ? ((await r.json()) as HalalPlaces) : null;
    if (!d || !Array.isArray(d.places)) throw new Error(file);
    return d;
  };
  try {
    known = both(await read('halal-places.json'), await read('mosques.json'));
  } catch {
    asked = null;
  }
}

export function useHalalPlaces(): HalalPlace[] {
  const [places, setPlaces] = useState(known);
  useEffect(() => {
    let live = true;
    asked ??= newer();
    void asked.then(() => live && setPlaces(known));
    return () => {
      live = false;
    };
  }, []);
  return places;
}
