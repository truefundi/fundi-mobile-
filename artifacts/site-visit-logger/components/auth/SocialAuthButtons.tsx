import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';

type Props = {
  onGoogle: () => void;
  onApple: () => void;
  loadingProvider: 'google' | 'apple' | null;
  disabled?: boolean;
};

/**
 * Compact side-by-side Google & Apple auth buttons with a subtle divider,
 * designed to fit cleanly on Step 1 of Login and Register without extra scroll.
 */
export function SocialAuthButtons({ onGoogle, onApple, loadingProvider, disabled }: Props) {
  const colors = useColors();
  const { t } = useLanguage();
  const { isDark } = useTheme();
  const busy = Boolean(loadingProvider) || Boolean(disabled);
  const btnBg = isDark ? '#1c1c1e' : '#f1f5f9';
  const btnBorder = isDark ? '#2e2e34' : '#e2e8f0';

  return (
    <View style={styles.wrap}>
      <View style={styles.dividerRow}>
        <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
        <Text style={[styles.dividerText, { color: colors.mutedForeground }]}>{t.common.orContinueWith}</Text>
        <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
      </View>

      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.common.continueWithGoogle}
          testID="auth-google-button"
          onPress={onGoogle}
          disabled={busy}
          style={({ pressed }) => [
            styles.socialBtn,
            {
              backgroundColor: btnBg,
              borderColor: btnBorder,
              opacity: busy && loadingProvider !== 'google' ? 0.5 : pressed ? 0.8 : 1,
            },
          ]}
        >
          {loadingProvider === 'google' ? (
            <ActivityIndicator size="small" color={colors.foreground} />
          ) : (
            <>
              <Ionicons name="logo-google" size={18} color={colors.foreground} />
              <Text style={[styles.socialText, { color: colors.foreground }]}>Google</Text>
            </>
          )}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.common.continueWithApple}
          testID="auth-apple-button"
          onPress={onApple}
          disabled={busy}
          style={({ pressed }) => [
            styles.socialBtn,
            {
              backgroundColor: btnBg,
              borderColor: btnBorder,
              opacity: busy && loadingProvider !== 'apple' ? 0.5 : pressed ? 0.8 : 1,
            },
          ]}
        >
          {loadingProvider === 'apple' ? (
            <ActivityIndicator size="small" color={colors.foreground} />
          ) : (
            <>
              <Ionicons name="logo-apple" size={20} color={colors.foreground} />
              <Text style={[styles.socialText, { color: colors.foreground }]}>Apple</Text>
            </>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12, marginTop: 14 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth },
  dividerText: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  row: { flexDirection: 'row', gap: 10 },
  socialBtn: {
    flex: 1,
    height: 48,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  socialText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
});
