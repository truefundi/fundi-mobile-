import React, { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, type TextInputInstance, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { PIN_LENGTH } from '@/constants/auth';
import { useTheme } from '@/context/ThemeContext';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';
import { useResponsive } from '@/hooks/useResponsive';

type PinFieldProps = {
  value: string;
  onChange: (pin: string) => void;
  label?: string;
  error?: string;
  autoFocus?: boolean;
  testID?: string;
  allowToggleVisibility?: boolean;
  /** Number of boxes; PIN_LENGTH by default (6 for an SMS code). */
  length?: number;
  /** Mask the digits. Off for one-time codes, which are not secret once used. */
  masked?: boolean;
};

export function PinField({
  value,
  onChange,
  label,
  error,
  autoFocus = false,
  testID = 'pin-input',
  allowToggleVisibility = true,
  length = PIN_LENGTH,
  masked = true,
}: PinFieldProps) {
  const colors = useColors();
  const { t } = useLanguage();
  const { isDark } = useTheme();
  const { isCompact, isShort } = useResponsive();
  const cellHeight = isCompact || isShort ? 54 : 62;
  const cellGap = isCompact || length > 5 ? 7 : 10;
  const inputRef = useRef<TextInputInstance>(null);
  const [isSecure, setIsSecure] = useState(masked);
  const [isFocused, setIsFocused] = useState(false);

  const cleanDigits = value.replace(/\D/g, '').slice(0, length);

  return (
    <View style={styles.container}>
      {label || (allowToggleVisibility && masked) ? (
        <View style={[styles.labelRow, !label && styles.iconOnlyRow]}>
          {label ? <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text> : null}
          {allowToggleVisibility && masked ? (
            <Pressable
              onPress={() => setIsSecure(!isSecure)}
              hitSlop={10}
              style={({ pressed }) => [styles.toggleBtn, { opacity: pressed ? 0.65 : 1 }]}
              accessibilityRole="button"
              accessibilityLabel={isSecure ? t.common.showPin : t.common.hidePin}
              testID={`${testID}-toggle-visibility`}
            >
              <Feather
                name={isSecure ? 'eye' : 'eye-off'}
                size={18}
                color={isSecure ? colors.mutedForeground : colors.primary}
              />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label ?? t.common.enterPinDigits(length)}
        onPress={() => inputRef.current?.focus()}
        style={[styles.cellRow, { gap: cellGap }]}
      >
        {Array.from({ length }).map((_, index) => {
          const char = cleanDigits[index] ?? '';
          const active = isFocused && index === cleanDigits.length;
          const filled = index < cleanDigits.length;

          return (
            <View
              key={index}
              style={[
                styles.cell,
                {
                  height: cellHeight,
                  backgroundColor: isDark ? '#1c1c1e' : '#f1f5f9',
                  borderColor: error
                    ? colors.destructive
                    : active
                    ? colors.primary
                    : filled
                    ? colors.primary + '80'
                    : isDark
                    ? '#2e2e32'
                    : '#e2e8f0',
                  borderWidth: active || error ? 1.5 : 1,
                },
              ]}
            >
              {char ? (
                <Text maxFontSizeMultiplier={1.2} style={[styles.cellText, isCompact && { fontSize: 19 }, { color: colors.foreground }]}>
                  {isSecure ? '●' : char}
                </Text>
              ) : null}
            </View>
          );
        })}

        <TextInput
          ref={inputRef}
          accessibilityLabel={label ?? t.common.pinInput}
          testID={testID}
          value={cleanDigits}
          onChangeText={(text) => {
            const digits = text.replace(/\D/g, '').slice(0, length);
            onChange(digits);
          }}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          keyboardType="number-pad"
          maxLength={length}
          autoFocus={autoFocus && Platform.OS !== 'web'}
          style={styles.hiddenInput}
          caretHidden
        />
      </Pressable>

      {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginVertical: 4,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  iconOnlyRow: {
    justifyContent: 'flex-end',
  },
  label: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  toggleText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
  },
  cellRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    position: 'relative',
    height: 62,
    gap: 10,
  },
  cell: {
    flex: 1,
    height: 62,
    maxWidth: 66,
    borderWidth: 1,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 22,
    letterSpacing: 1,
  },
  hiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.01,
    height: '100%',
    width: '100%',
    color: 'transparent',
  },
  error: {
    fontFamily: 'Inter_500Medium',
    
    fontSize: 12,
    lineHeight: 16,
    marginTop: 6,
  },
});
