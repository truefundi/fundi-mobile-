import { vibrate, notify } from '@/lib/haptics';
import * as Location from 'expo-location';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
import { PageHeading } from '@/components/ui/PageHeading';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { useProfile } from '@/context/ProfileContext';
import { PLACE_ICON, type SavedPlace } from '@/constants/places';

export default function SavedLocationsScreen() {
  const colors = useColors();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { savedPlaces, addSavedPlace, selectPlace, updateSavedPlace, removeSavedPlace, preferences } = useProfile();
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const [isCapturing, setIsCapturing] = useState(false);
  const [editingPlace, setEditingPlace] = useState<SavedPlace | null>(null);
  const [labelInput, setLabelInput] = useState(''); // Name for user recognition
  const [addressInput, setAddressInput] = useState(''); // Address label / landmark / direction
  const [error, setError] = useState('');

  const captureCurrentLocation = async () => {
    setError('');
    setIsCapturing(true);
    try {
      if (Platform.OS !== 'web') {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!perm.granted) {
          setError(t.home.locationPermissionRequired);
          setIsCapturing(false);
          return;
        }
      }
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const lat = current.coords.latitude;
      const lng = current.coords.longitude;
      
      let streetAddress = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      if (Platform.OS !== 'web') {
        // Without a street name the coordinates still make a usable location.
        const [place] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng }).catch(() => []);
        if (place) {
          streetAddress = [place.street, place.district, place.city].filter(Boolean).join(', ') || streetAddress;
        }
      }

      setEditingPlace({
        id: 'new-' + Date.now(),
        label: t.home.currentSpot,
        address: streetAddress,
        kind: 'Home',
        latitude: lat,
        longitude: lng,
      });
      setLabelInput(t.home.currentSpot);
      setAddressInput(streetAddress);
      await vibrate();
    } catch {
      setError(t.home.couldNotGetLocation);
    } finally {
      setIsCapturing(false);
    }
  };

  const savePlace = async () => {
    if (!labelInput.trim() || !addressInput.trim()) {
      setError(t.home.nameAndAddressRequired);
      return;
    }
    setError('');
    const isNew = Boolean(editingPlace?.id.startsWith('new-'));
    try {
      if (editingPlace && isNew) {
        await addSavedPlace({
          label: labelInput.trim(),
          address: addressInput.trim(),
          kind: 'Other',
          latitude:
            addressInput.trim() === editingPlace.address
              ? editingPlace.latitude ?? null
              : null,
          longitude:
            addressInput.trim() === editingPlace.address
              ? editingPlace.longitude ?? null
              : null,
        });
      } else if (editingPlace) {
        await updateSavedPlace(editingPlace.id, {
          label: labelInput.trim(),
          address: addressInput.trim(),
          ...(addressInput.trim() !== editingPlace.address
            ? { latitude: null, longitude: null }
            : {}),
        });
      }
      setEditingPlace(null);
      notify('success');
      // A new place becomes the current location: go back to see it there.
      if (isNew) leave();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t.home.couldNotSaveLocation);
    }
  };

  /** Uses a saved place as the current location. */
  const choosePlace = async (id: string) => {
    setError('');
    try {
      await selectPlace(id);
      notify('success');
      leave();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t.home.couldNotSaveLocation);
    }
  };

  const deletePlace = async (id: string) => {
    setError('');
    try {
      await removeSavedPlace(id);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t.home.couldNotRemoveLocation);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.topBar, { paddingTop: Platform.OS === 'web' ? 12 : insets.top + 8 }]}>
        <BackButton onPress={leave} />
        <Text style={[styles.titleTop, { color: colors.foreground }]}>{t.savedLocations}</Text>
        <View style={{ width: 34 }} />
      </View>

      <KeyboardAwareScrollViewCompat contentContainerStyle={styles.content}>
        <PageHeading
          eyebrow={t.home.locationsEyebrow}
          title={t.home.manageSpots}
          subtitle={t.home.manageSpotsSubtitle}
        />

        <Button
          label={t.home.captureCurrentLocation}
          icon="navigate"
          loading={isCapturing}
          onPress={captureCurrentLocation}
          testID="capture-current-location"
          style={styles.captureBtn}
        />

        {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}

        {editingPlace && (
          <View style={[styles.editorCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.editorTitle, { color: colors.foreground }]}>
              {editingPlace.id.startsWith('new-') ? t.addSavedLocation : t.home.editSavedLocation}
            </Text>
            
            <Text style={[styles.inputFieldLabel, { color: colors.foreground }]}>{t.home.placeNameLabel}</Text>
            <TextInput
              value={labelInput}
              onChangeText={setLabelInput}
              placeholder={t.home.placeNamePlaceholder}
              placeholderTextColor={colors.mutedForeground}
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
            />

            <Text style={[styles.inputFieldLabel, { color: colors.foreground }]}>{t.home.addressLabel}</Text>
            <TextInput
              value={addressInput}
              onChangeText={setAddressInput}
              placeholder={t.home.addressPlaceholder}
              placeholderTextColor={colors.mutedForeground}
              multiline
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border, minHeight: 70 }]}
            />

            <View style={styles.editorActions}>
              <Button label={t.home.cancel} variant="outline" size="small" onPress={() => setEditingPlace(null)} style={{ flex: 1 }} />
              <Button label={t.home.saveLocation} size="small" onPress={savePlace} testID="save-location" style={{ flex: 1 }} />
            </View>
          </View>
        )}

        <View style={styles.listContainer}>
          {savedPlaces
            .filter((place) => editingPlace?.id !== place.id)
            .map((place) => {
              const selected = place.id === preferences.defaultPlaceId;
              return (
              <View key={place.id} style={[styles.placeItem, { backgroundColor: colors.card, borderColor: selected ? colors.primary : colors.border }]}>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={t.home.useLocationA11y(place.label, place.address)}
                  testID={`saved-place-${place.id}`}
                  onPress={() => void choosePlace(place.id)}
                  style={({ pressed }) => [styles.placeSelect, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Ionicons
                    name={selected ? 'checkmark-circle' : PLACE_ICON[place.kind] || 'location-outline'}
                    size={20}
                    color={colors.primary}
                  />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={[styles.placeLabel, { color: colors.foreground }]}>{place.label}</Text>
                    <Text style={[styles.placeAddress, { color: colors.mutedForeground }]} numberOfLines={2}>{place.address}</Text>
                    <Text style={[styles.placeAddress, styles.placeState, { color: colors.primary }]}>
                      {selected ? t.home.locationInUse : t.home.tapToUseLocation}
                    </Text>
                  </View>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setEditingPlace(place);
                    setLabelInput(place.label);
                    setAddressInput(place.address);
                  }}
                  style={styles.actionIconBtn}
                >
                  <Feather name="edit-2" size={16} color={colors.primary} />
                </Pressable>
                <Pressable
                  onPress={() => void deletePlace(place.id)}
                  style={styles.actionIconBtn}
                >
                  <Feather name="trash-2" size={16} color={colors.destructive} />
                </Pressable>
              </View>
              );
            })}
        </View>
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { paddingHorizontal: 20, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  titleTop: { fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 32 },
  captureBtn: { marginTop: 16, marginBottom: 12 },
  errorText: { fontSize: 13, marginTop: 6, fontWeight: '500' },
  editorCard: { borderWidth: 1, borderRadius: 14, padding: 16, marginTop: 16, gap: 8 },
  editorTitle: { fontFamily: 'Inter_700Bold', fontSize: 15, marginBottom: 4 },
  inputFieldLabel: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 4 },
  input: { borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 14, fontFamily: 'Inter_400Regular' },
  editorActions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  listContainer: { marginTop: 20, gap: 12 },
  placeItem: { flexDirection: 'row', alignItems: 'center', padding: 14, borderWidth: 1, borderRadius: 12 },
  placeSelect: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  placeState: { fontFamily: 'Inter_600SemiBold' },
  placeLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  placeAddress: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 2 },
  actionIconBtn: { padding: 8, marginLeft: 4 },
});
