import { Feather, Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { StageScreen } from '@/components/ui/StageScreen';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { formatPhone, PIN_LENGTH } from '@/constants/auth';
import { PLACE_ICON } from '@/constants/places';
import { useProfile } from '@/context/ProfileContext';
import { useColors } from '@/hooks/useColors';
import { useTheme, type ThemePreference } from '@/context/ThemeContext';
import { LANGUAGE_OPTIONS, useLanguage, type AppLanguage } from '@/context/LanguageContext';
import { localeTag } from '@/i18n';

const LANGUAGE_HINTS: Record<AppLanguage, string> = {
  rw: 'Ururimi rw’Ikinyarwanda',
  en: 'English (International)',
  fr: 'Français (International)',
};

/** Reached from Profile: the few things a customer sets once and forgets. */
export default function SettingsScreen() {
  const colors = useColors();
  const { theme, setTheme } = useTheme();
  const { language, setLanguage, t } = useLanguage();
  const router = useRouter();
  const { profile: account, savedPlaces, preferences, updatePreferences, selectPlace } = useProfile();
  const [error, setError] = useState('');

  if (!account) return null;

  const set = (patch: Parameters<typeof updatePreferences>[0]) => {
    setError('');
    updatePreferences(patch).catch(() => setError(t.home.settingNotSaved));
  };

  const memberSince = new Date(account.createdAt).toLocaleDateString(localeTag(language), { day: 'numeric', month: 'long', year: 'numeric' });
  const version = Constants.expoConfig?.version ?? '1.0.0';

  const THEME_OPTIONS: Array<{ id: ThemePreference; label: string; hint: string; icon: 'sun' | 'moon' | 'smartphone' }> = [
    { id: 'light', label: t.themeLight, hint: t.themeLightHint, icon: 'sun' },
    { id: 'dark', label: t.themeDark, hint: t.themeDarkHint, icon: 'moon' },
    { id: 'system', label: t.themeSystem, hint: t.themeSystemHint, icon: 'smartphone' },
  ];

  return (
    <StageScreen
      eyebrow={t.yourTapFundiAccount}
      title={t.settings}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
    >
      <View>
        <Text style={[styles.section, { color: colors.foreground }]}>{t.newRequestsSection}</Text>
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {savedPlaces.length > 0 ? t.newRequestsHintWithPlaces : t.newRequestsHintEmpty}
        </Text>
        {savedPlaces.length === 0 ? (
          <View style={[styles.card, styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>{t.savePlaceFirst}</Text>
            <Button
              label={t.addSavedLocation}
              icon="location-outline"
              variant="outline"
              size="small"
              onPress={() => router.push('/saved-locations')}
              testID="settings-add-place"
            />
          </View>
        ) : (
          <View accessibilityRole="radiogroup" style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {savedPlaces.map((place, index) => {
              const selected = preferences.defaultPlaceId === place.id;
              return (
                <Pressable
                  key={place.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${place.label}, ${place.address}`}
                  testID={`settings-default-${place.id}`}
                  // Tapping the chosen place again clears it, so there is no separate "none" option.
                  onPress={() => (selected ? set({ defaultPlaceId: undefined }) : void selectPlace(place.id).catch(() => undefined))}
                  style={({ pressed }) => [
                    styles.placeRow,
                    index < savedPlaces.length - 1 ? { borderBottomColor: colors.border, borderBottomWidth: 1 } : null,
                    { opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <View style={[styles.placeIcon, { backgroundColor: selected ? colors.primary : colors.secondary }]}>
                    <Ionicons name={PLACE_ICON[place.kind]} size={18} color={selected ? colors.primaryForeground : colors.primary} />
                  </View>
                  <View style={styles.placeCopy}>
                    <Text numberOfLines={1} style={[styles.placeLabel, { color: colors.foreground }]}>{place.label}</Text>
                    <Text numberOfLines={2} style={[styles.placeAddress, { color: colors.mutedForeground }]}>{place.address}</Text>
                  </View>
                  <View style={[styles.radio, { borderColor: selected ? colors.primary : colors.border }]}>
                    {selected ? <View style={[styles.radioFill, { backgroundColor: colors.primary }]} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      <View>
        <Text style={[styles.section, { color: colors.foreground }]}>{t.appearanceSection}</Text>
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {t.appearanceHint}
        </Text>
        <View accessibilityRole="radiogroup" style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {THEME_OPTIONS.map((opt, index) => {
            const selected = theme === opt.id;
            return (
              <Pressable
                key={opt.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={opt.label}
                testID={`settings-theme-${opt.id}`}
                onPress={() => void setTheme(opt.id)}
                style={({ pressed }) => [
                  styles.placeRow,
                  index < THEME_OPTIONS.length - 1 ? { borderBottomColor: colors.border, borderBottomWidth: 1 } : null,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <View style={[styles.placeIcon, { backgroundColor: selected ? colors.primary : colors.secondary }]}>
                  <Feather name={opt.icon} size={18} color={selected ? colors.primaryForeground : colors.primary} />
                </View>
                <View style={styles.placeCopy}>
                  <Text numberOfLines={1} style={[styles.placeLabel, { color: colors.foreground }]}>{opt.label}</Text>
                  <Text numberOfLines={1} style={[styles.placeAddress, { color: colors.mutedForeground }]}>{opt.hint}</Text>
                </View>
                <View style={[styles.radio, { borderColor: selected ? colors.primary : colors.border }]}>
                  {selected ? <View style={[styles.radioFill, { backgroundColor: colors.primary }]} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View>
        <Text style={[styles.section, { color: colors.foreground }]}>{t.languageSection}</Text>
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {t.languageHint}
        </Text>
        <View accessibilityRole="radiogroup" style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {LANGUAGE_OPTIONS.map((opt, index) => {
            const selected = language === opt.code;
            return (
              <Pressable
                key={opt.code}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={opt.label}
                testID={`settings-language-${opt.code}`}
                onPress={() => setLanguage(opt.code)}
                style={({ pressed }) => [
                  styles.placeRow,
                  index < LANGUAGE_OPTIONS.length - 1 ? { borderBottomColor: colors.border, borderBottomWidth: 1 } : null,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <View style={[styles.placeIcon, { backgroundColor: selected ? colors.primary : colors.secondary }]}>
                  <Text
                    style={[
                      styles.langBadgeText,
                      { color: selected ? colors.primaryForeground : colors.primary },
                    ]}
                  >
                    {opt.shortLabel}
                  </Text>
                </View>
                <View style={styles.placeCopy}>
                  <Text numberOfLines={1} style={[styles.placeLabel, { color: colors.foreground }]}>{opt.label}</Text>
                  <Text numberOfLines={1} style={[styles.placeAddress, { color: colors.mutedForeground }]}>
                    {LANGUAGE_HINTS[opt.code]}
                  </Text>
                </View>
                <View style={[styles.radio, { borderColor: selected ? colors.primary : colors.border }]}>
                  {selected ? <View style={[styles.radioFill, { backgroundColor: colors.primary }]} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View>
        <Text style={[styles.section, { color: colors.foreground }]}>{t.phoneSection}</Text>
        <View style={styles.switchWrap}>
          <SwitchRow
            icon="smartphone"
            title={t.vibration}
            hint={t.vibrationHint}
            value={preferences.haptics}
            onValueChange={(haptics) => set({ haptics })}
            accessibilityLabel={t.vibration}
            testID="settings-haptics"
          />
        </View>
      </View>

      <View>
        <Text style={[styles.section, { color: colors.foreground }]}>{t.accountSection}</Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.row, { borderBottomColor: colors.border, borderBottomWidth: 1 }]}>
            <Feather name="phone" size={18} color={colors.primary} />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>{t.phoneNumber}</Text>
            <Text testID="settings-phone" style={[styles.rowValue, { color: colors.mutedForeground }]}>{formatPhone(account.phone)}</Text>
          </View>
          <View style={[styles.row, { borderBottomColor: colors.border, borderBottomWidth: 1 }]}>
            <Feather name="calendar" size={18} color={colors.primary} />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>{t.memberSince}</Text>
            <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>{memberSince}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.updateProfile}
            testID="settings-update-profile"
            onPress={() => router.push('/edit-profile')}
            style={({ pressed }) => [styles.row, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Feather name="user" size={18} color={colors.primary} />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>{t.updateProfile}</Text>
            <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
          </Pressable>
        </View>
      </View>

      <View>
        <Text style={[styles.section, { color: colors.foreground }]}>{t.securitySection}</Text>
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {t.home.pinSignsYouIn(PIN_LENGTH)}
        </Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.changePin}
            testID="settings-change-pin"
            onPress={() => router.push('/change-pin' as any)}
            style={({ pressed }) => [styles.row, { borderBottomColor: colors.border, borderBottomWidth: 1, opacity: pressed ? 0.65 : 1 }]}
          >
            <Feather name="lock" size={18} color={colors.primary} />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>{t.changePin}</Text>
            <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.forgotPinResetSms}
            testID="settings-reset-pin"
            onPress={() => router.push({ pathname: '/change-pin' as any, params: { mode: 'reset' } })}
            style={({ pressed }) => [styles.row, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Feather name="message-square" size={18} color={colors.primary} />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>{t.forgotPinResetSms}</Text>
            <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
          </Pressable>
        </View>
      </View>

      <View>
        <Text style={[styles.section, { color: colors.foreground }]}>{t.aboutSection}</Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.row}>
            <Feather name="info" size={18} color={colors.primary} />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>{t.appVersion}</Text>
            <Text testID="settings-version" style={[styles.rowValue, { color: colors.mutedForeground }]}>{version}</Text>
          </View>
        </View>
      </View>

      {error ? (
        <View style={styles.errorRow} accessibilityLiveRegion="polite">
          <Feather name="alert-circle" size={15} color={colors.destructive} />
          <Text testID="settings-error" style={[styles.error, { color: colors.destructive }]}>{error}</Text>
        </View>
      ) : null}
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  section: { fontFamily: 'Inter_700Bold', fontSize: 17, letterSpacing: -0.25, marginTop: 8 },
  hint: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, marginTop: 4 },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
  placeIcon: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  langBadgeText: { fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 0.4 },
  placeCopy: { flex: 1, minWidth: 0 },
  placeLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  placeAddress: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, marginTop: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioFill: { width: 11, height: 11, borderRadius: 6 },
  switchWrap: { marginTop: 11 },
  card: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 15, marginTop: 11 },
  emptyCard: { paddingVertical: 15, gap: 11, alignItems: 'flex-start' },
  emptyText: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54 },
  rowLabel: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 14 },
  rowValue: { fontFamily: 'Inter_500Medium', fontSize: 13, flexShrink: 1, textAlign: 'right' },
  errorRow: { flexDirection: 'row', gap: 7, alignItems: 'flex-start' },
  error: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 18 },
});
