import { Feather, Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ModeSlider } from '@/components/ui/ModeSlider';
import { DEFAULT_LOCATION } from '@/constants/profile';
import { useProfile } from '@/context/ProfileContext';
import { useNotifications } from '@/context/NotificationContext';
import { useColors } from '@/hooks/useColors';
import { useResponsive } from '@/hooks/useResponsive';
import { useTheme } from '@/context/ThemeContext';
import { useLanguage } from '@/context/LanguageContext';

function greeting(goodMorning: string, goodAfternoon: string, goodEvening: string): string {
  const hour = new Date().getHours();
  if (hour < 12) return goodMorning;
  if (hour < 18) return goodAfternoon;
  return goodEvening;
}

/**
 * Editorial top header carried across tabs:
 * Row 1: Compact mode slider + borderless soft-filled theme & notification buttons.
 * Row 2: Stacked greeting & bold first name on the left, tappable location pill on the right.
 */
export function AppHeader() {
  const colors = useColors();
  const { isDark, toggleTheme } = useTheme();
  const { t } = useLanguage();
  const router = useRouter();
  const { safeTop, gutter, isCompact } = useResponsive();
  const { profile: account } = useProfile();
  const { unreadCount } = useNotifications();

  const firstName = account?.name.split(' ')[0] ?? '';
  const locationLabel = account?.location?.trim() || DEFAULT_LOCATION || t.common.setLocation;
  const surfaceBg = isDark ? '#1c1c1e' : '#f1f5f9';
  const locationBg = isDark ? '#18181b' : '#fff7ed';
  const btnSize = isCompact ? 40 : 44;

  return (
    <View style={[styles.header, { paddingTop: safeTop + 6, paddingHorizontal: gutter }]}>
      <View style={styles.topRow}>
        <View style={styles.slider}>
          <ModeSlider variant="header" onPressAvatar={() => router.navigate('/profile')} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isDark ? t.common.switchToLightMode : t.common.switchToDarkMode}
          testID="home-theme-toggle"
          onPress={() => void toggleTheme()}
          style={({ pressed }) => [
            styles.iconButton,
            { width: btnSize, height: btnSize, borderRadius: btnSize / 2, backgroundColor: surfaceBg, opacity: pressed ? 0.72 : 1 },
          ]}
        >
          <Feather name={isDark ? 'sun' : 'moon'} size={18} color={isDark ? '#facc15' : colors.foreground} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={unreadCount ? t.common.openNotificationsUnread(unreadCount) : t.common.openNotifications}
          testID="home-notifications-button"
          onPress={() => router.navigate('/notifications')}
          style={({ pressed }) => [
            styles.iconButton,
            { width: btnSize, height: btnSize, borderRadius: btnSize / 2, backgroundColor: surfaceBg, opacity: pressed ? 0.72 : 1 },
          ]}
        >
          <Feather name="bell" size={18} color={colors.foreground} />
          {unreadCount > 0 ? (
            <View style={[styles.badge, { backgroundColor: colors.primary, borderColor: colors.background }]}>
              <Text style={[styles.badgeText, { color: colors.primaryForeground }]}>
                {unreadCount > 9 ? '9+' : unreadCount}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <View style={styles.greetingRow}>
        <View style={styles.greetingBlock}>
          <Text maxFontSizeMultiplier={1.25} numberOfLines={1} style={[styles.greetingEyebrow, { color: colors.mutedForeground }]}>
            {greeting(t.goodMorning, t.goodAfternoon, t.goodEvening)}
          </Text>
          {firstName ? (
            <Text maxFontSizeMultiplier={1.25} numberOfLines={1} style={[styles.userName, isCompact && { fontSize: 20, lineHeight: 25 }, { color: colors.foreground }]}>
              {firstName}
            </Text>
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.common.currentLocation(locationLabel)}
          onPress={() => router.push('/saved-locations')}
          hitSlop={6}
          style={({ pressed }) => [
            styles.locationPill,
            { backgroundColor: locationBg, opacity: pressed ? 0.78 : 1 },
          ]}
        >
          <Ionicons name="location-sharp" size={13} color={colors.primary} />
          <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={[styles.locationText, { color: colors.foreground }]}>
            {locationLabel}
          </Text>
          <Feather name="chevron-down" size={12} color={colors.mutedForeground} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 20, paddingBottom: 12 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  slider: { flex: 1 },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: 'Inter_700Bold', fontSize: 9 },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 16,
  },
  greetingBlock: { flex: 1, minWidth: 0 },
  greetingEyebrow: { fontFamily: 'Inter_500Medium', fontSize: 12, letterSpacing: 0.1 },
  userName: { fontFamily: 'Inter_700Bold', fontSize: 23, lineHeight: 28, letterSpacing: -0.5, marginTop: 1 },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    maxWidth: '46%',
  },
  locationText: { fontFamily: 'Inter_600SemiBold', fontSize: 12, flexShrink: 1 },
});
