import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LanguageSwitcher } from '@/components/auth/LanguageSwitcher';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';
import { useResponsive } from '@/hooks/useResponsive';

type Props = {
  onRegister: () => void;
  onLogin: () => void;
};

/**
 * Welcome screen: pure black canvas with top-right language switcher, centered
 * TapFundi logo + headline & subtitle, and bottom-anchored orange pill Register
 * CTA with inline Log in link.
 */
export function WelcomeStep({ onRegister, onLogin }: Props) {
  const colors = useColors();
  const { t } = useLanguage();
  const { width, safeTop, safeBottom, isShort, isCompact, gutter } = useResponsive();

  const logoSize = isShort
    ? Math.min(168, Math.round(width * 0.44))
    : Math.min(220, Math.round(width * 0.54));
  const logoRadius = Math.round(logoSize * 0.24);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />

      <View style={[styles.topBar, { top: safeTop + 12, right: gutter }]}>
        <LanguageSwitcher darkSurface />
      </View>

      <View style={[styles.heroCenter, { paddingTop: safeTop + (isShort ? 44 : 56), paddingHorizontal: gutter + 4 }]}>
        <Image
          source={require('../../assets/images/icon.png')}
          style={{ width: logoSize, height: logoSize, borderRadius: logoRadius }}
          contentFit="cover"
          accessibilityLabel={t.common.tapFundiLogo}
        />

        <View style={[styles.copy, isShort && { marginTop: 18 }]}>
          <Text maxFontSizeMultiplier={1.25} accessibilityRole="header" style={[styles.headline, isCompact && { fontSize: 22, lineHeight: 28 }]}>
            {t.welcomeHeadline}
          </Text>
          <Text maxFontSizeMultiplier={1.25} style={[styles.subline, isCompact && { fontSize: 14, lineHeight: 20 }]}>{t.welcomeSubline}</Text>
        </View>
      </View>

      <View style={[styles.actions, { paddingHorizontal: gutter, paddingBottom: safeBottom + 20 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.register}
          testID="welcome-register-button"
          onPress={onRegister}
          style={({ pressed }) => [
            styles.primaryButton,
            {
              backgroundColor: colors.primary,
              opacity: pressed ? 0.88 : 1,
              transform: [{ scale: pressed ? 0.985 : 1 }],
            },
          ]}
        >
          <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>{t.register}</Text>
        </Pressable>

        <View style={styles.loginRow}>
          <Text style={styles.loginPrompt}>{t.alreadyHaveAccount}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.logIn}
            testID="welcome-login-button"
            hitSlop={10}
            onPress={onLogin}
            style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
          >
            <Text style={[styles.loginLink, { color: colors.primary }]}>{t.logIn}</Text>
          </Pressable>
        </View>

        <Text style={styles.legal}>{t.welcomeLegal}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'space-between',
  },
  topBar: {
    position: 'absolute',
    right: 20,
    zIndex: 10,
  },
  heroCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  copy: {
    alignItems: 'center',
    marginTop: 28,
  },
  headline: {
    fontFamily: 'Inter_700Bold',
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.4,
    color: '#ffffff',
    textAlign: 'center',
  },
  subline: {
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    lineHeight: 22,
    color: 'rgba(255,255,255,0.68)',
    textAlign: 'center',
    marginTop: 12,
    maxWidth: 310,
  },
  actions: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  primaryButton: {
    width: '100%',
    height: 54,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 16,
    letterSpacing: 0.1,
  },
  loginRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 18,
  },
  loginPrompt: {
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    color: 'rgba(255,255,255,0.68)',
  },
  loginLink: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
  legal: {
    fontFamily: 'Inter_400Regular',
    fontSize: 11,
    textAlign: 'center',
    color: 'rgba(255,255,255,0.42)',
    marginTop: 16,
  },
});
