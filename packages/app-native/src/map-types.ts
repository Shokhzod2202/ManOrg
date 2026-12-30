import type { ViewStyle } from 'react-native';
import type { HalalPlace } from './halal-places';

export interface MapStore {
  id: string;
  name: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  logoUrl?: string | null;
  /** False for a store the client has not joined; left out means joined. */
  joined?: boolean;
  usesHayPay?: boolean;
}
export type Located = MapStore & { latitude: number; longitude: number };
export const located = (s: MapStore): s is Located =>
  Number.isFinite(s.latitude) && Number.isFinite(s.longitude);

export interface At {
  lat: number;
  lng: number;
}
export interface StoresMapProps {
  stores: MapStore[];
  places: HalalPlace[];
  /** The person's place, once known. */
  me: At | null;
  /** Fly here: a chosen place, or the person after "Find me". A new object flies again. */
  focus: At | null;
  /** Fit these and the person (Near me). */
  fit: At[] | null;
  /** How much of the map the panel and the tab bar cover. */
  covered: { top: number; bottom: number };
  onStore: (s: MapStore) => void;
  onPlace: (p: HalalPlace) => void;
  style?: ViewStyle;
}

/** Stores are green, restaurants red, mosques gold (the website's colours). */
export const PLACE_COLOURS: Record<HalalPlace['kind'], string> = {
  shop: '#1f8a70',
  restaurant: '#d63c3c',
  cis: '#1f8a70',
  mosque: '#c9a227',
};
/** All of South Korea, when nothing else is known. */
export const KOREA: [number, number] = [127.8, 36.3];
