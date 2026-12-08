import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppTextInput } from '@/components/ui/AppTextInput';
import {
  LocationPickerMap,
  type MapCoordinates,
} from '@/components/ui/LocationPickerMap';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { PLACE_ICON, type SavedPlace } from '@/constants/places';
import {
  addSavedLocation,
  parseSavedLocations,
  savedLocationsStorageKey,
  type SavedLocation,
} from '@/services/saved-locations';

export type LocationSelection = {
  address: string;
  latitude: number | null;
  longitude: number | null;
};

type LocationSuggestion = MapCoordinates & {
  displayName: string;
};

type Props = {
  value: LocationSelection;
  onChange: (selection: LocationSelection) => void;
  purpose: 'technician' | 'job';
  hasError?: boolean;
  savedPlaces?: SavedPlace[];
  /** Hide the embedded map widget when only search, GPS button, and address input are needed. */
  hideMap?: boolean;
};

function normalizeCoordinates(coordinates: MapCoordinates): MapCoordinates {
  return {
    latitude: Number(coordinates.latitude.toFixed(6)),
    longitude: Number(coordinates.longitude.toFixed(6)),
  };
}

function isCoordinateAddress(address: string): boolean {
  return /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/u.test(address.trim());
}

async function describeCoordinates(position: MapCoordinates) {
  if (Platform.OS === 'web') return 'Selected map location';
  try {
    const [place] = await Location.reverseGeocodeAsync(position);
    if (!place) return 'Selected map location';
    const parts = [
      [place.streetNumber, place.street].filter(Boolean).join(' '),
      place.district,
      place.city,
      place.region,
    ].filter((part): part is string => !!part && part.trim().length > 0);
    const unique = parts.filter((part, index) => parts.indexOf(part) === index);
    return unique.length ? unique.join(', ') : 'Selected map location';
  } catch {
    return 'Selected map location';
  }
}

export function LocationPicker({
  value,
  onChange,
  purpose,
  hasError = false,
  savedPlaces = [],
  hideMap = false,
}: Props) {
  const colors = useColors();
  const { apiRequest, account } = useAuth();
  const storageKey = savedLocationsStorageKey(account?.id);
  const [query, setQuery] = useState(value.address);
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [savedLocations, setSavedLocations] = useState<SavedLocation[]>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [isResolvingAddress, setIsResolvingAddress] = useState(false);
  const [currentCenter, setCurrentCenter] = useState<MapCoordinates | null>(null);
  const [error, setError] = useState('');
  const [suggestionError, setSuggestionError] = useState('');
  const selectedSearchValue = useRef<string | null>(
    value.latitude !== null && value.longitude !== null ? value.address : null,
  );
  const onChangeRef = useRef(onChange);
  const suggestionRequestId = useRef(0);

  const coordinates =
    value.latitude !== null && value.longitude !== null
      ? { latitude: value.latitude, longitude: value.longitude }
      : null;

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Automatically zoom the map to the user's current GPS position (falling back to Kigali in LocationPickerMap).
  useEffect(() => {
    if (Platform.OS === 'web' || hideMap) return;
    let active = true;
    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        const granted = perm.granted
          ? true
          : (await Location.requestForegroundPermissionsAsync()).granted;
        if (!granted || !active) return;

        const last = await Location.getLastKnownPositionAsync();
        if (last && active) {
          setCurrentCenter({
            latitude: last.coords.latitude,
            longitude: last.coords.longitude,
          });
        }
        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (active) {
          setCurrentCenter({
            latitude: current.coords.latitude,
            longitude: current.coords.longitude,
          });
        }
      } catch {
        // Map stays cleanly centered on Kigali if GPS is unavailable.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(storageKey)
      .then((raw) => {
        if (active) setSavedLocations(parseSavedLocations(raw));
      })
      .catch((failure: unknown) => {
        console.error('Could not load saved locations.', failure);
      });
    return () => {
      active = false;
    };
  }, [storageKey]);

  useEffect(() => {
    setQuery(value.address);
    selectedSearchValue.current =
      value.latitude !== null && value.longitude !== null ? value.address : null;
  }, [value.address, value.latitude, value.longitude]);

  useEffect(() => {
    if (
      !coordinates ||
      !isCoordinateAddress(value.address) ||
      selectedSearchValue.current !== value.address
    ) {
      return;
    }

    let active = true;
    void describeCoordinates(coordinates).then((address) => {
      if (active && address !== value.address) {
        const normalized = normalizeCoordinates(coordinates);
        selectedSearchValue.current = address;
        setQuery(address);
        onChangeRef.current({
          address,
          latitude: normalized.latitude,
          longitude: normalized.longitude,
        });
      }
    });
    return () => {
      active = false;
    };
  }, [value.address, value.latitude, value.longitude]);

  useEffect(() => {
    const search = query.trim();
    const requestId = ++suggestionRequestId.current;
    if (search.length < 3 || search === selectedSearchValue.current) {
      setSuggestions([]);
      setIsLoadingSuggestions(false);
      setSuggestionError('');
      return;
    }

    setIsLoadingSuggestions(true);
    setSuggestionError('');
    const timer = setTimeout(() => {
      void apiRequest<LocationSuggestion[]>(
        '/api/v1/jobs/location-suggestions',
        {
          body: {
            query: search,
            ...(coordinates
              ? {
                  latitude: coordinates.latitude,
                  longitude: coordinates.longitude,
                }
              : {}),
          },
        },
      )
        .then((results) => {
          if (requestId === suggestionRequestId.current) setSuggestions(results);
        })
        .catch((failure: unknown) => {
          if (requestId === suggestionRequestId.current) {
            setSuggestions([]);
            setSuggestionError(
              failure instanceof Error
                ? failure.message
                : 'Could not load matching places. Try again.',
            );
          }
        })
        .finally(() => {
          if (requestId === suggestionRequestId.current) {
            setIsLoadingSuggestions(false);
          }
        });
    }, 350);

    return () => clearTimeout(timer);
  }, [apiRequest, coordinates?.latitude, coordinates?.longitude, query]);

  const selectLocation = (
    address: string,
    selectedCoordinates: MapCoordinates,
  ) => {
    const normalized = normalizeCoordinates(selectedCoordinates);
    const resolvedAddress = address.trim();
    selectedSearchValue.current = resolvedAddress;
    setQuery(resolvedAddress);
    setSuggestions([]);
    setSuggestionError('');
    setError('');
    onChange({
      address: resolvedAddress,
      latitude: normalized.latitude,
      longitude: normalized.longitude,
    });
  };

  const useCurrentLocation = async () => {
    setError('');
    setIsLocating(true);
    try {
      if (Platform.OS === 'web') {
        if (!navigator.geolocation) {
          throw new Error('Current location is not available in this browser.');
        }
        navigator.geolocation.getCurrentPosition(
          async (position) => {
            const selected = normalizeCoordinates({
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
            });
            const address = await describeCoordinates(selected);
            selectLocation(address, selected);
            setIsLocating(false);
          },
          () => {
            setError('Allow location access to use your current location.');
            setIsLocating(false);
          },
        );
        return;
      }

      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Allow location access to use your current location.');
      }
      const current = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const selected = normalizeCoordinates({
        latitude: current.coords.latitude,
        longitude: current.coords.longitude,
      });
      const address = await describeCoordinates(selected);
      selectLocation(address, selected);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'We could not read your location. Try again.',
      );
    } finally {
      setIsLocating(false);
    }
  };

  const selectSuggestion = (suggestion: LocationSuggestion) => {
    selectLocation(suggestion.displayName, suggestion);
  };

  const selectSavedLocation = (location: SavedLocation) => {
    if (
      typeof location.latitude === 'number' &&
      typeof location.longitude === 'number'
    ) {
      selectLocation(location.address, {
        latitude: location.latitude,
        longitude: location.longitude,
      });
      return;
    }
    selectedSearchValue.current = location.address;
    setQuery(location.address);
    setSuggestions([]);
    setSuggestionError('');
    setError('');
    onChange({
      address: location.address,
      latitude: null,
      longitude: null,
    });
  };

  const locateEnteredAddress = async () => {
    const address = value.address.trim();
    if (address.length < 3) {
      setError('Enter an address with at least 3 characters first.');
      return;
    }
    if (address.length > 200) {
      setError('Shorten the address or choose an approximate pin on the map.');
      return;
    }
    setError('');
    setIsResolvingAddress(true);
    try {
      const result = await apiRequest<MapCoordinates>(
        '/api/v1/jobs/geocode-location',
        { body: { location: address } },
      );
      selectLocation(address, result);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? `No map point found. This address can still be saved and used. ${failure.message}`
          : 'No map point found. This address can still be saved and used.',
      );
    } finally {
      setIsResolvingAddress(false);
    }
  };

  const saveCurrentLocation = async () => {
    const address = value.address.trim();
    if (!address) {
      setError('Enter an address before saving this location.');
      return;
    }
    try {
      const next = addSavedLocation(savedLocations, address, coordinates);
      await AsyncStorage.setItem(storageKey, JSON.stringify(next));
      setSavedLocations(next);
      setError('');
    } catch (failure) {
      setError(
        failure instanceof Error
          ? `Could not save this location. ${failure.message}`
          : 'Could not save this location.',
      );
    }
  };

  return (
    <View style={styles.container}>
      {savedPlaces.length > 0 ? (
        <View style={styles.savedPlaceChips}>
          {savedPlaces.map((place) => {
            const selected = value.address === place.address;
            return (
              <Pressable
                key={place.id}
                accessibilityRole="button"
                onPress={() => {
                  const hasCoordinates =
                    typeof place.latitude === 'number' &&
                    typeof place.longitude === 'number';
                  if (hasCoordinates) {
                    selectLocation(place.address, {
                      latitude: place.latitude!,
                      longitude: place.longitude!,
                    });
                    return;
                  }
                  selectedSearchValue.current = place.address;
                  setQuery(place.address);
                  setSuggestions([]);
                  setError('');
                  onChange({
                    address: place.address,
                    latitude: null,
                    longitude: null,
                  });
                }}
                style={[
                  styles.savedPlaceChip,
                  {
                    borderColor: selected ? colors.primary : colors.border,
                    backgroundColor: selected ? colors.primary : colors.card,
                  },
                ]}
              >
                <Ionicons
                  name={PLACE_ICON[place.kind]}
                  size={15}
                  color={selected ? colors.primaryForeground : colors.primary}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.buttonText,
                    {
                      color: selected
                        ? colors.primaryForeground
                        : colors.foreground,
                    },
                  ]}
                >
                  {place.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {!hideMap ? (
        <Text style={[styles.label, { color: colors.foreground }]}>
          {purpose === 'technician'
            ? 'Search for your base location'
            : 'Search for the service location'}
        </Text>
      ) : null}
      <View
        style={[
          styles.searchCard,
          { backgroundColor: colors.card, borderColor: hasError && hideMap ? colors.destructive : colors.border },
        ]}
      >
        <Ionicons name="location-outline" size={19} color={colors.primary} />
        <AppTextInput
          accessibilityLabel={`Search ${purpose} location`}
          testID={`${purpose}-location-search`}
          value={query}
          onChangeText={(text) => {
            selectedSearchValue.current = null;
            setQuery(text);
            setSuggestions([]);
            setSuggestionError('');
            if (hideMap) {
              setError('');
              onChange({ address: text, latitude: null, longitude: null });
            }
          }}
          returnKeyType="search"
          maxLength={200}
          placeholder="District, sector, or neighborhood"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.searchInput, { color: colors.foreground }]}
        />
        {isLoadingSuggestions ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : null}
      </View>
      {suggestions.length > 0 ? (
        <View
          style={[
            styles.suggestions,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          {suggestions.map((suggestion, index) => (
            <Pressable
              key={`${suggestion.latitude}-${suggestion.longitude}-${suggestion.displayName}`}
              accessibilityRole="button"
              testID={`${purpose}-location-suggestion-${index}`}
              onPress={() => selectSuggestion(suggestion)}
              style={[
                styles.suggestion,
                index < suggestions.length - 1 && {
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border,
                },
              ]}
            >
              <Ionicons name="location-outline" size={17} color={colors.primary} />
              <Text style={[styles.suggestionText, { color: colors.foreground }]}>
                {suggestion.displayName}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : suggestionError ? (
        <Text style={[styles.helper, { color: colors.destructive }]}>
          {suggestionError}
        </Text>
      ) : !hideMap && query.trim().length >= 3 && !isLoadingSuggestions ? (
        <Text style={[styles.helper, { color: colors.mutedForeground }]}>
          No matching places found. Enter the address below or choose a map pin.
        </Text>
      ) : null}
      {!hideMap ? (
        <Text style={[styles.attribution, { color: colors.mutedForeground }]}>
          © OpenStreetMap contributors · Search by Photon
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: isLocating, busy: isLocating }}
        testID={`${purpose}-use-current-location`}
        onPress={() => void useCurrentLocation()}
        disabled={isLocating}
        style={[
          styles.currentLocationButton,
          { borderColor: colors.border, backgroundColor: colors.card },
        ]}
      >
        {isLocating ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <Ionicons name="navigate-outline" size={18} color={colors.primary} />
        )}
        <Text style={[styles.buttonText, { color: colors.primary }]}>
          {isLocating ? 'Finding your location…' : 'Use current location'}
        </Text>
      </Pressable>

      {!hideMap ? (
        <>
          <View style={[styles.mapFrame, { borderColor: colors.border }]}>
            {Platform.OS === 'web' ? (
              <View style={[styles.webMapFallback, { backgroundColor: colors.secondary }]}>
                <Ionicons name="map-outline" size={24} color={colors.primary} />
                <Text style={[styles.helper, { color: colors.foreground }]}>
                  Search for a place, use your current location, or locate the address below.
                </Text>
              </View>
            ) : (
              <LocationPickerMap
                value={coordinates}
                center={currentCenter}
                onChange={(selected) => {
                  void describeCoordinates(selected).then((address) =>
                    selectLocation(address, selected),
                  );
                }}
              />
            )}
          </View>
          <Text style={[styles.helper, { color: colors.mutedForeground }]}>
            {coordinates
              ? `Map pin selected · ${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}`
              : 'Tap the map to set an approximate location.'}
          </Text>

          <Text style={[styles.label, { color: colors.foreground }]}>
            {purpose === 'technician'
              ? 'Base address and directions'
              : 'Address and directions'}
          </Text>
          <AppTextInput
            accessibilityLabel={
              purpose === 'technician'
                ? 'Technician base address'
                : 'Service address'
            }
            testID={`${purpose}-location-address`}
            value={value.address}
            onChangeText={(address) => {
              selectedSearchValue.current = null;
              setQuery(address);
              setSuggestions([]);
              setSuggestionError('');
              setError('');
              onChange({ address, latitude: null, longitude: null });
            }}
            maxLength={255}
            placeholder="District, sector, or nearby landmark"
            placeholderTextColor={colors.mutedForeground}
            style={[
              styles.addressInput,
              {
                backgroundColor: colors.card,
                borderColor: hasError ? colors.destructive : colors.border,
                color: colors.foreground,
              },
            ]}
          />
          <View style={styles.actionRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: isResolvingAddress, busy: isResolvingAddress }}
              testID={`${purpose}-locate-address`}
              onPress={() => void locateEnteredAddress()}
              disabled={isResolvingAddress}
              style={[
                styles.actionButton,
                { backgroundColor: colors.primary, opacity: isResolvingAddress ? 0.7 : 1 },
              ]}
            >
              {isResolvingAddress ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : null}
              <Text style={[styles.actionText, { color: colors.primaryForeground }]}>
                {isResolvingAddress ? 'Locating…' : 'Locate entered address'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              testID={`${purpose}-save-location`}
              onPress={() => void saveCurrentLocation()}
              style={[
                styles.actionButton,
                { backgroundColor: colors.secondary, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.actionText, { color: colors.foreground }]}>
                Add to saved locations
              </Text>
            </Pressable>
          </View>
          <Text style={[styles.helper, { color: colors.mutedForeground }]}>
            Saved locations stay on this device for future technician applications
            and job requests.
          </Text>
        </>
      ) : null}

      {savedLocations.length > 0 ? (
        <View style={styles.savedLocations}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            Saved and recent locations
          </Text>
          {savedLocations.map((location, index) => (
            <Pressable
              key={`${location.address}-${index}`}
              accessibilityRole="button"
              testID={`${purpose}-saved-location-${index}`}
              onPress={() => selectSavedLocation(location)}
              style={[
                styles.savedLocation,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Ionicons name="time-outline" size={16} color={colors.primary} />
              <Text
                style={[styles.suggestionText, { color: colors.foreground }]}
                numberOfLines={1}
              >
                {location.address}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={[styles.helper, { color: colors.destructive }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 9 },
  savedPlaceChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  savedPlaceChip: {
    minHeight: 36,
    maxWidth: '100%',
    borderWidth: 1,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 13, marginTop: 5 },
  searchCard: {
    minHeight: 50,
    borderWidth: 1,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
  },
  searchInput: { flex: 1, minHeight: 48, fontFamily: 'Inter_400Regular', fontSize: 13 },
  suggestions: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  suggestion: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  suggestionText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17 },
  attribution: { fontFamily: 'Inter_400Regular', fontSize: 10 },
  currentLocationButton: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  mapFrame: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  webMapFallback: {
    minHeight: 125,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 14,
  },
  helper: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16 },
  addressInput: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 12,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
  },
  actionRow: { flexDirection: 'row', gap: 8 },
  actionButton: {
    flex: 1,
    minHeight: 42,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  actionText: { fontFamily: 'Inter_600SemiBold', fontSize: 11, textAlign: 'center' },
  savedLocations: { gap: 7 },
  savedLocation: {
    minHeight: 42,
    borderWidth: 1,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
  },
});
