import type { MapCoordinates } from '@/components/ui/LocationPickerMap';

export const SAVED_LOCATIONS_KEY = '@fundi/recent-service-locations';
export const MAX_SAVED_LOCATIONS = 5;

export type SavedLocation = {
  address: string;
  latitude: number | null;
  longitude: number | null;
};

export function savedLocationsStorageKey(accountId?: string): string {
  return `${SAVED_LOCATIONS_KEY}:${accountId ?? 'guest'}`;
}

export function parseSavedLocations(raw: string | null): SavedLocation[] {
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((item): SavedLocation[] => {
    if (
      typeof item !== 'object' ||
      item === null ||
      !('address' in item) ||
      typeof item.address !== 'string'
    ) {
      return [];
    }
    const latitude =
      'latitude' in item && typeof item.latitude === 'number'
        ? item.latitude
        : null;
    const longitude =
      'longitude' in item && typeof item.longitude === 'number'
        ? item.longitude
        : null;
    if ((latitude === null) !== (longitude === null)) return [];
    return [{ address: item.address, latitude, longitude }];
  });
}

export function addSavedLocation(
  locations: SavedLocation[],
  address: string,
  coordinates?: MapCoordinates | null,
): SavedLocation[] {
  const normalizedAddress = address.trim();
  return [
    {
      address: normalizedAddress,
      latitude: coordinates?.latitude ?? null,
      longitude: coordinates?.longitude ?? null,
    },
    ...locations.filter(
      (location) =>
        location.address.toLowerCase() !== normalizedAddress.toLowerCase(),
    ),
  ].slice(0, MAX_SAVED_LOCATIONS);
}
