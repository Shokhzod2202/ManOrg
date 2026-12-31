/** The organization's place and reminder settings (GET /organization/location). */
export interface WorkPlace {
  enabled: boolean;
  latitude: number | null;
  longitude: number | null;
  radiusM: number;
}

/**
 * The circle the phone watches for, or null when there is nothing to watch. Phones do not notice
 * smaller circles than about 100 metres reliably.
 */
export function regionOf(place: WorkPlace | null, org: string) {
  if (!place?.enabled || place.latitude === null || place.longitude === null) return null;
  return {
    identifier: org,
    latitude: place.latitude,
    longitude: place.longitude,
    radius: Math.max(100, place.radiusM),
    notifyOnEnter: true,
    notifyOnExit: false,
  };
}
