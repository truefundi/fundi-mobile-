import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LANGUAGE_OPTIONS, useLanguage, type AppLanguage } from '@/context/LanguageContext';
import { useTheme } from '@/context/ThemeContext';
import { useColors } from '@/hooks/useColors';

/**
 * Top-right language pill ("EN v globe") that opens a clean bottom-sheet picker
 * for Kinyarwanda, English, and Français.
 */
type Props = {
  /** Force dark pill styling when rendered over a dark hero image (e.g. Welcome screen). */
  darkSurface?: boolean;
};

export function LanguageSwitcher({ darkSurface = false }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { language, setLanguage, shortLabel, t } = useLanguage();
  const [open, setOpen] = useState(false);

  const useDarkPill = darkSurface || isDark;
  const pillBg = darkSurface ? 'rgba(28,28,30,0.86)' : isDark ? '#1c1c1e' : '#f1f5f9';
  const pillTextColor = useDarkPill ? '#ffffff' : colors.foreground;
  const pillChevronColor = useDarkPill ? 'rgba(255,255,255,0.72)' : colors.mutedForeground;
  const sheetBg = isDark ? '#000000' : colors.background;
  const listBg = isDark ? '#18181b' : '#f8fafc';
  const dividerColor = isDark ? '#27272a' : '#e2e8f0';

  const handleSelect = (code: AppLanguage) => {
    setLanguage(code);
    setOpen(false);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t.chooseLanguage}
        testID="language-switcher-button"
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.pill,
          { backgroundColor: pillBg, opacity: pressed ? 0.78 : 1 },
        ]}
      >
        <Text style={[styles.code, { color: pillTextColor }]}>{shortLabel}</Text>
        <Feather name="chevron-down" size={14} color={pillChevronColor} />
        <Feather name="globe" size={20} color={colors.primary} style={styles.globe} />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />

          <View
            style={[
              styles.sheet,
              {
                backgroundColor: sheetBg,
                paddingBottom: Math.max(24, insets.bottom + 18),
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
                {t.chooseLanguage}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.common.close}
                onPress={() => setOpen(false)}
                hitSlop={10}
                style={({ pressed }) => [
                  styles.closeBtn,
                  {
                    backgroundColor: isDark ? '#9ca3af' : '#cbd5e1',
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Feather name="x" size={15} color={isDark ? '#09090b' : '#0f172a'} />
              </Pressable>
            </View>

            <View style={[styles.card, { backgroundColor: listBg }]}>
              {LANGUAGE_OPTIONS.map((option, index) => {
                const selected = option.code === language;
                return (
                  <React.Fragment key={option.code}>
                    {index > 0 ? (
                      <View style={[styles.divider, { backgroundColor: dividerColor }]} />
                    ) : null}
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      testID={`language-option-${option.code}`}
                      onPress={() => handleSelect(option.code)}
                      style={({ pressed }) => [
                        styles.row,
                        { opacity: pressed ? 0.7 : 1 },
                      ]}
                    >
                      <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                        {option.label}
                      </Text>
                      {selected ? (
                        <Feather name="check-circle" size={21} color={colors.primary} />
                      ) : null}
                    </Pressable>
                  </React.Fragment>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingLeft: 14,
    paddingRight: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  code: {
    fontFamily: 'Inter_700Bold',
    fontSize: 14,
    letterSpacing: 0.2,
  },
  globe: {
    marginLeft: 4,
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.62)',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  sheetTitle: {
    fontFamily: 'Inter_700Bold',
    fontSize: 18,
    letterSpacing: -0.2,
  },
  closeBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 18,
  },
  rowLabel: {
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 18,
  },
});
