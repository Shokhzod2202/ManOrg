import { NearMap } from '@manorg/app-native';
import type { PageProps } from './props';

/** A distributor's Map: HayPay's map with every halal shop, restaurant and mosque, to find new stores. */
export function MapPage({ bottom }: PageProps) {
  return <NearMap bottom={bottom} startHere />;
}
