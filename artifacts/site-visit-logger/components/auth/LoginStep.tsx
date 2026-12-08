import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { groupDigits, nationalDigits, PIN_LENGTH } from '@/constants/auth';
import { DEFAULT_COUNTRY, type Country } from '@/constants/countries';
import { AuthStepTransition, type TransitionDirection } from '@/components/auth/AuthStepTransition';
import { CountryPickerModal } from '@/components/auth/CountryPickerModal';
import { LanguageSwitcher } from '@/components/auth/LanguageSwitcher';
import { SocialAuthButtons } from '@/components/auth/SocialAuthButtons';
import { PinField } from '@/components/auth/PinField';
import { CountryFlag } from '@/components/ui/CountryFlag';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { useTheme } from '@/context/ThemeContext';
import { useColors } from '@/hooks/useColors';

type Props = {
  onBack: () => void;
  onRegister: () => void;
  /** Opens the forgotten-PIN reset. */
  onForgotPin: () => void;
};

type LoginStage = 'phone' | 'pin';

/**
 * Two-step Login matching the clean reference layout:
 * 1) Enter phone number (split flag + phone input) -> Continue.
 * 2) "Glad to see you again!" + 5-digit PIN boxes + right-aligned "Forgot PIN?" -> Continue.
 */
export function LoginStep({ onBack, onRegister, onForgotPin }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const { t } = useLanguage();
  const { login, googleLogin, appleLogin } = useAuth();
  const [socialLoading, setSocialLoading] = useState<'google' | 'apple' | null>(null);

  const [stage, setStage] = useState<LoginStage>('phone');
  const [stageDirection, setStageDirection] = useState<TransitionDirection>('forward');
  const [digits, setDigits] = useState('');
  const [selectedCountry, setSelectedCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const fieldBg = isDark ? '#1c1c1e' : '#f1f5f9';

  const minPhoneDigits = selectedCountry.nationalDigits ? selectedCountry.nationalDigits - 1 : 7;
  const phoneValid = digits.length >= minPhoneDigits;
  const pinValid = pin.length === PIN_LENGTH;

  const handleGoogleLogin = async () => {
    setSocialLoading('google');
    setError('');
    try {
      await googleLogin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSocialLoading(null);
    }
  };

  const handleAppleLogin = async () => {
    setSocialLoading('apple');
    setError('');
    try {
      await appleLogin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Apple sign-in failed.');
    } finally {
      setSocialLoading(null);
    }
  };

  const handleContinuePhone = () => {
    if (!phoneValid) return;
    setError('');
    setStageDirection('forward');
    setStage('pin');
  };

  const handleBack = () => {
    setError('');
    if (stage === 'pin') {
      setStageDirection('back');
      setStage('phone');
      return;
    }
    onBack();
  };

  const submitPin = async () => {
    if (!pinValid || isLoggingIn) return;
    setIsLoggingIn(true);
    setError('');

    try {
      const fullPhoneNumber = `${selectedCountry.dialCode}${digits.replace(/^0+/, '')}`;
      await login(fullPhoneNumber, pin);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Sign in failed. Please check your credentials.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  return (
    <View style={styles.step}>
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          testID="login-back-button"
          onPress={handleBack}
          hitSlop={12}
          style={({ pressed }) => [styles.backBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Feather name="chevron-left" size={28} color={colors.foreground} />
        </Pressable>
        {stage === 'phone' ? <LanguageSwitcher /> : null}
      </View>

      <AuthStepTransition stepKey={stage} direction={stageDirection} style={styles.stageContainer}>
      {stage === 'phone' ? (
        <>
          <View style={styles.main}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
              {t.loginPhoneTitle}
            </Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
              {t.loginPhoneSubtitle}
            </Text>

            <View style={styles.phoneRow}>
              <Pressable
                onPress={() => setPickerVisible(true)}
                accessibilityRole="button"
                accessibilityLabel="Select country calling code"
                style={({ pressed }) => [
                  styles.flagBox,
                  { backgroundColor: fieldBg, opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <CountryFlag code={selectedCountry.code} fallbackEmoji={selectedCountry.flag} size={22} />
              </Pressable>

              <View style={[styles.phoneInputBox, { backgroundColor: fieldBg }]}>
                <Text style={[styles.dialPrefix, { color: digits ? colors.foreground : colors.mutedForeground }]}>
                  {selectedCountry.dialCode}
                </Text>
                <TextInput
                  accessibilityLabel="Phone number"
                  testID="login-phone-input"
                  value={groupDigits(digits)}
                  onChangeText={(entered) => {
                    setDigits(nationalDigits(entered, selectedCountry.nationalDigits));
                    setError('');
                  }}
                  placeholder={selectedCountry.sampleNumber ?? '789 534 491'}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="phone-pad"
                  textContentType="telephoneNumber"
                  autoComplete="tel"
                  returnKeyType="done"
                  onSubmitEditing={handleContinuePhone}
                  style={[styles.textInput, { color: colors.foreground }]}
                />
              </View>
            </View>

            {error ? (
              <Text testID="login-error" style={[styles.error, { color: colors.destructive }]}>
                {error}
              </Text>
            ) : null}
          </View>

          <View style={styles.footer}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.continue}
              accessibilityState={{ disabled: !phoneValid }}
              testID="login-continue-button"
              onPress={handleContinuePhone}
              disabled={!phoneValid}
              style={({ pressed }) => [
                styles.primaryButton,
                {
                  backgroundColor: colors.primary,
                  opacity: !phoneValid ? 0.45 : pressed ? 0.88 : 1,
                  transform: [{ scale: pressed && phoneValid ? 0.985 : 1 }],
                },
              ]}
            >
              <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>{t.continue}</Text>
            </Pressable>

            <SocialAuthButtons
              onGoogle={() => void handleGoogleLogin()}
              onApple={() => void handleAppleLogin()}
              loadingProvider={socialLoading}
            />

            <View style={styles.switchRow}>
              <Text style={[styles.switchText, { color: colors.mutedForeground }]}>{t.noAccount}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.register}
                testID="go-to-register-button"
                onPress={onRegister}
                hitSlop={10}
                style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
              >
                <Text style={[styles.switchAction, { color: colors.primary }]}>{t.register}</Text>
              </Pressable>
            </View>
          </View>
        </>
      ) : (
        <>
          <View style={styles.main}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
              {t.loginPinTitle}
            </Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
              {t.loginPinSubtitle}
            </Text>

            <PinField
              value={pin}
              onChange={(val) => {
                setPin(val);
                setError('');
              }}
              testID="login-pin-input"
            />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.forgotPin}
              testID="login-forgot-pin"
              onPress={onForgotPin}
              hitSlop={10}
              style={({ pressed }) => [styles.forgotRow, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={[styles.forgotText, { color: colors.primary }]}>{t.forgotPin}</Text>
            </Pressable>

            {error ? (
              <Text testID="login-error" style={[styles.error, { color: colors.destructive }]}>
                {error}
              </Text>
            ) : null}
          </View>

          <View style={styles.footer}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.continue}
              accessibilityState={{ disabled: !pinValid || isLoggingIn, busy: isLoggingIn }}
              testID="login-button"
              onPress={submitPin}
              disabled={!pinValid || isLoggingIn}
              style={({ pressed }) => [
                styles.primaryButton,
                {
                  backgroundColor: colors.primary,
                  opacity: !pinValid || isLoggingIn ? 0.45 : pressed ? 0.88 : 1,
                  transform: [{ scale: pressed && pinValid && !isLoggingIn ? 0.985 : 1 }],
                },
              ]}
            >
              {isLoggingIn ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : (
                <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>{t.continue}</Text>
              )}
            </Pressable>
          </View>
        </>
      )}
      </AuthStepTransition>

      <CountryPickerModal
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        onSelect={(country) => {
          setSelectedCountry(country);
          setError('');
        }}
        selectedCountry={selectedCountry}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  step: {
    flex: 1,
  },
  stageContainer: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 40,
  },
  backBtn: {
    marginLeft: -8,
    padding: 4,
  },
  main: {
    marginTop: 64,
  },
  title: {
    fontFamily: 'Inter_700Bold',
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.4,
  },
  subtitle: {
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
    marginBottom: 24,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  flagBox: {
    width: 68,
    height: 54,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phoneInputBox: {
    flex: 1,
    height: 54,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
  },
  dialPrefix: {
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
  },
  textInput: {
    flex: 1,
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
    height: '100%',
  },
  forgotRow: {
    alignSelf: 'flex-end',
    marginTop: 18,
    paddingVertical: 4,
  },
  forgotText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
  error: {
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
    lineHeight: 18,
    marginTop: 14,
  },
  footer: {
    marginTop: 'auto',
    paddingTop: 28,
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
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 18,
  },
  switchText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
  },
  switchAction: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
});
