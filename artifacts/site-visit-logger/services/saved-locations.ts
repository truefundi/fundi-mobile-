import type { MapCoordinates } from '@/components/ui/LocationPickerMap';

export const SAVED_LOCATIONS_KEY = '@fundi/recent-service-locations';
export const MAX_SAVED_LOCATIONS = 5;

export type SavedLocation = MapCoordinates & {
  address: string;
};

export function parseSavedLocations(raw: string | null): SavedLocation[] {
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (item): item is SavedLocation =>
      typeof item === 'object' &&
      item !== null &&
      'address' in item &&
      typeof item.address === 'string' &&
      'latitude' in item &&
      typeof item.latitude === 'number' &&
      'longitude' in item &&
      typeof item.longitude === 'number',
  );
}

export function addSavedLocation(
  locations: SavedLocation[],
  address: string,
  coordinates: MapCoordinates,
): SavedLocation[] {
  const normalizedAddress = address.trim();
  return [
    { address: normalizedAddress, ...coordinates },
    ...locations.filter(
      (location) =>
        location.address.toLowerCase() !== normalizedAddress.toLowerCase(),
    ),
  ].slice(0, MAX_SAVED_LOCATIONS);
}
