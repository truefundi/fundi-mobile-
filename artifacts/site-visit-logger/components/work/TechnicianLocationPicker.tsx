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
import {
  addSavedLocation,
  parseSavedLocations,
  SAVED_LOCATIONS_KEY,
  type SavedLocation,
} from '@/services/saved-locations';

type LocationSelection = {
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

export function TechnicianLocationPicker({ value, onChange }: Props) {
  const colors = useColors();
  const { apiRequest } = useAuth();
  const [query, setQuery] = useState(value.address);
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [savedLocations, setSavedLocations] = useState<SavedLocation[]>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [isResolvingAddress, setIsResolvingAddress] = useState(false);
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

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(SAVED_LOCATIONS_KEY)
      .then((raw) => {
        if (active) setSavedLocations(parseSavedLocations(raw));
      })
      .catch((failure: unknown) => {
        console.error('Could not load saved locations.', failure);
      });
    return () => {
      active = false;
    };
  }, []);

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
      void apiRequest<LocationSuggestion[]>('/api/v1/jobs/location-suggestions', {
        body: {
          query: search,
          latitude: coordinates?.latitude ?? -1.9441,
          longitude: coordinates?.longitude ?? 30.0619,
        },
      })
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
    selectLocation(location.address, location);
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
          ? `This address could not be located. ${failure.message}`
          : 'This address could not be located. Choose a search result or map pin.',
      );
    } finally {
      setIsResolvingAddress(false);
    }
  };

  const saveCurrentLocation = async () => {
    const address = value.address.trim();
    if (!address || !coordinates) {
      setError('Choose a place or map pin before saving this location.');
      return;
    }
    try {
      const next = addSavedLocation(savedLocations, address, coordinates);
      await AsyncStorage.setItem(SAVED_LOCATIONS_KEY, JSON.stringify(next));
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
      <Text style={[styles.label, { color: colors.foreground }]}>
        Search for your base location
      </Text>
      <View
        style={[
          styles.searchCard,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Ionicons name="search-outline" size={19} color={colors.primary} />
        <AppTextInput
          accessibilityLabel="Search technician base location"
          testID="technician-location-search"
          value={query}
          onChangeText={(text) => {
            selectedSearchValue.current = null;
            setQuery(text);
            setSuggestions([]);
            setSuggestionError('');
          }}
          returnKeyType="search"
          maxLength={200}
          placeholder="Search a place or address"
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
              testID={`technician-location-suggestion-${index}`}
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
      ) : query.trim().length >= 3 && !isLoadingSuggestions ? (
        <Text style={[styles.helper, { color: colors.mutedForeground }]}>
          No matching places found. Enter the address below or choose a map pin.
        </Text>
      ) : null}
      <Text style={[styles.attribution, { color: colors.mutedForeground }]}>
        © OpenStreetMap contributors · Search by Photon
      </Text>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: isLocating, busy: isLocating }}
        testID="technician-use-current-location"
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
        Base address and directions
      </Text>
      <AppTextInput
        accessibilityLabel="Technician base address"
        testID="technician-base-address"
        value={value.address}
        onChangeText={(address) => {
          selectedSearchValue.current = null;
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
            borderColor: colors.border,
            color: colors.foreground,
          },
        ]}
      />
      <View style={styles.actionRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isResolvingAddress, busy: isResolvingAddress }}
          testID="technician-locate-address"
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
          testID="technician-save-location"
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
        This adds the location to this device's saved list. Tap Save changes or
        Submit for review to save it to your technician profile.
      </Text>

      {savedLocations.length > 0 ? (
        <View style={styles.savedLocations}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            Saved and recent locations
          </Text>
          {savedLocations.map((location, index) => (
            <Pressable
              key={`${location.address}-${index}`}
              accessibilityRole="button"
              testID={`technician-saved-location-${index}`}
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
