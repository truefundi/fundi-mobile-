import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/Button';
import { LocationPicker, type LocationSelection } from '@/components/ui/LocationPicker';
import { useLanguage } from '@/context/LanguageContext';
import { useProfile } from '@/context/ProfileContext';
import { KeyboardDoneRow, KeyboardSpace, SheetScroll } from '@/components/ui/Keyboard';
import { useColors } from '@/hooks/useColors';
import type { ChatLocationPayload } from '@/lib/chat-rooms-api';
import { geocodeLocation } from '@/lib/jobs-api';

const NOTHING: LocationSelection = { address: '', latitude: null, longitude: null };

type Props = { onClose: () => void; onSend: (place: ChatLocationPayload) => void };

/** Picks a place to send: where the person is now, a saved place, or one they search for. */
export function ShareLocationSheet({ onClose, onSend }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useLanguage();
  const { savedPlaces } = useProfile();
  const [place, setPlace] = useState<LocationSelection>(NOTHING);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const address = place.address.trim();

  const send = async () => {
    setError('');
    setBusy(true);
    try {
      // Places saved by typing their address have no map point yet.
      const point =
        place.latitude !== null && place.longitude !== null
          ? { latitude: place.latitude, longitude: place.longitude }
          : await geocodeLocation(address);
      const saved = savedPlaces.find((item) => item.address === place.address);
      onSend({
        latitude: point.latitude,
        longitude: point.longitude,
        name: saved?.label ?? null,
        address: address === t.common.selectedMapLocation ? null : address,
      });
      onClose();
    } catch {
      setError(t.chat.placeNotFound);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardSpace style={styles.fill}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={t.common.dismiss} />
        <View
          style={[styles.sheet, { backgroundColor: colors.background, borderColor: colors.border, paddingBottom: Math.max(insets.bottom, 16) }]}
          testID="share-location-sheet"
        >
          <View style={styles.top}>
            <Text style={[styles.title, { color: colors.foreground }]}>{t.chat.shareLocation}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t.chat.close}>
              <Ionicons name="close" size={22} color={colors.mutedForeground} />
            </Pressable>
          </View>
          <SheetScroll contentContainerStyle={styles.body}>
            <LocationPicker
              value={place}
              onChange={(next) => {
                setPlace(next);
                setError('');
              }}
              purpose="job"
              savedPlaces={savedPlaces}
              hideMap
            />
          </SheetScroll>
          {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
          <Button
            label={t.chat.sendLocation}
            onPress={() => void send()}
            disabled={address.length < 3 || busy}
            loading={busy}
            testID="share-location-send"
          />
        </View>
        <KeyboardDoneRow />
      </KeyboardSpace>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(17, 24, 39, 0.45)' },
  sheet: { maxHeight: '92%', flexShrink: 1, borderTopWidth: 1, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, gap: 12 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  body: { paddingBottom: 6 },
  error: { fontFamily: 'Inter_400Regular', fontSize: 12 },
});
