import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { groupDigits, nationalDigits, PIN_LENGTH } from '@/constants/auth';
import { DEFAULT_COUNTRY, type Country } from '@/constants/countries';
import { AuthStepTransition, type TransitionDirection } from '@/components/auth/AuthStepTransition';
import { CountryPickerModal } from '@/components/auth/CountryPickerModal';
import { LanguageSwitcher } from '@/components/auth/LanguageSwitcher';
import { SocialAuthButtons } from '@/components/auth/SocialAuthButtons';
import { PinField } from '@/components/auth/PinField';
import { CountryFlag } from '@/components/ui/CountryFlag';
import { useAuth } from '@/context/AuthContext';
import { checkPhoneAvailability } from '@/lib/auth-api';
import { useLanguage } from '@/context/LanguageContext';
import { useTheme } from '@/context/ThemeContext';
import { useColors } from '@/hooks/useColors';

type Props = {
  onBack: () => void;
  onLogin: () => void;
};

type RegisterStage = 'details' | 'pin';

/**
 * Two-step registration:
 * 1) Full name, phone number and terms -> Continue. The number is checked with
 *    the API first, so a taken or invalid number is caught here, not after the PIN.
 * 2) Create and confirm the 5-digit PIN on one screen -> Register.
 */
export function RegisterStep({ onBack, onLogin }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const { t } = useLanguage();
  const { register, startGoogleRegistration, completeGoogleRegistration, appleRegister } = useAuth();
  const [socialLoading, setSocialLoading] = useState<'google' | 'apple' | null>(null);

  const [stage, setStage] = useState<RegisterStage>('details');
  const [stageDirection, setStageDirection] = useState<TransitionDirection>('forward');
  const [name, setName] = useState('');
  const [digits, setDigits] = useState('');
  const [selectedCountry, setSelectedCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingPhone, setIsCheckingPhone] = useState(false);
  /** The number already has an account: offer to log in instead. */
  const [phoneTaken, setPhoneTaken] = useState(false);

  const fieldBg = isDark ? '#1c1c1e' : '#f1f5f9';
  const checkboxBorder = isDark ? '#3f3f46' : '#cbd5e1';

  const minPhoneDigits = selectedCountry.nationalDigits ? selectedCountry.nationalDigits - 1 : 7;
  const phoneValid = digits.length >= minPhoneDigits;
  const detailsReady = name.trim().length >= 3 && phoneValid && agreed;

  const pinValid = pin.length === PIN_LENGTH;
  const confirmPinValid = confirmPin.length === PIN_LENGTH;
  const pinsMatch = pin === confirmPin;
  const pinMismatch = confirmPin.length === PIN_LENGTH && !pinsMatch;
  const confirmReady = pinValid && confirmPinValid && pinsMatch;
  const fullPhoneNumber = `${selectedCountry.dialCode}${digits.replace(/^0+/, '')}`;

  const handleGoogleRegister = async () => {
    setSocialLoading('google');
    setError('');
    try {
      const draft = await startGoogleRegistration();
      if (!draft) return;
      const chosenName = name.trim() || draft.displayName || 'TapFundi User';
      const cleanedDigits = digits.replace(/\D/g, '');
      const fullPhone = cleanedDigits.length >= minPhoneDigits ? `${selectedCountry.dialCode}${cleanedDigits}` : undefined;
      await completeGoogleRegistration(draft, chosenName, fullPhone);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.common.googleRegistrationFailed);
    } finally {
      setSocialLoading(null);
    }
  };

  const handleAppleRegister = async () => {
    setSocialLoading('apple');
    setError('');
    try {
      await appleRegister(name.trim() || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.common.appleRegistrationFailed);
    } finally {
      setSocialLoading(null);
    }
  };

  const handleContinueDetails = async () => {
    if (!detailsReady || isCheckingPhone) return;
    setError('');
    setPhoneTaken(false);
    setIsCheckingPhone(true);
    try {
      // Stop here if the number is taken or not accepted, before the user sets a PIN.
      const available = await checkPhoneAvailability(fullPhoneNumber);
      if (!available) {
        setPhoneTaken(true);
        setError(t.phoneTaken);
        return;
      }
      setStageDirection('forward');
      setStage('pin');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t.common.phoneCheckFailed);
    } finally {
      setIsCheckingPhone(false);
    }
  };

  const handleBack = () => {
    setError('');
    if (stage === 'pin') {
      setStageDirection('back');
      setStage('details');
      return;
    }
    onBack();
  };

  const submit = async () => {
    if (!confirmReady || isSubmitting) return;

    if (!pinsMatch) {
      setError(t.pinsMismatch);
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      await register(name, fullPhoneNumber, pin, 'CUSTOMER');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t.common.registrationFailed);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.step}>
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.common.back}
          testID="register-back-button"
          onPress={handleBack}
          hitSlop={12}
          style={({ pressed }) => [styles.backBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Feather name="chevron-left" size={28} color={colors.foreground} />
        </Pressable>
        {stage === 'details' ? <LanguageSwitcher /> : null}
      </View>

      <AuthStepTransition stepKey={stage} direction={stageDirection} style={styles.stageContainer}>
        {stage === 'details' ? (
          <>
            <View style={styles.main}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
                {t.registerTitle}
              </Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                {t.registerSubtitle}
              </Text>

              <View style={[styles.inputBox, { backgroundColor: fieldBg }]}>
                <Feather name="user" size={19} color={colors.mutedForeground} />
                <TextInput
                  accessibilityLabel={t.fullNamePlaceholder}
                  testID="name-input"
                  value={name}
                  onChangeText={(value) => {
                    setName(value);
                    setError('');
                  }}
                  placeholder={t.fullNamePlaceholder}
                  placeholderTextColor={colors.mutedForeground}
                  returnKeyType="next"
                  autoCapitalize="words"
                  autoComplete="name"
                  textContentType="name"
                  style={[styles.textInput, { color: colors.foreground }]}
                />
              </View>

              <View style={styles.phoneRow}>
                <Pressable
                  onPress={() => setPickerVisible(true)}
                  accessibilityRole="button"
                  accessibilityLabel={t.common.selectCallingCode}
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
                    accessibilityLabel={t.phoneNumber}
                    testID="register-phone-input"
                    value={groupDigits(digits)}
                    onChangeText={(entered) => {
                      setDigits(nationalDigits(entered, selectedCountry.nationalDigits));
                      setError('');
                      setPhoneTaken(false);
                    }}
                    placeholder={selectedCountry.sampleNumber ?? '789 534 491'}
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType="phone-pad"
                    textContentType="telephoneNumber"
                    autoComplete="tel"
                    returnKeyType="done"
                    onSubmitEditing={() => void handleContinueDetails()}
                    style={[styles.textInput, { color: colors.foreground }]}
                  />
                </View>
              </View>

              {error ? (
                <Text testID="register-error" accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
                  {error}
                </Text>
              ) : null}
              {phoneTaken ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t.logIn}
                  testID="register-phone-taken-login"
                  onPress={onLogin}
                  hitSlop={10}
                  style={({ pressed }) => [styles.takenLogin, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <Text style={[styles.switchAction, { color: colors.primary }]}>{t.logIn}</Text>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.footer}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: agreed }}
                testID="register-terms-checkbox"
                onPress={() => setAgreed((prev) => !prev)}
                style={styles.termsRow}
              >
                <View
                  style={[
                    styles.checkbox,
                    {
                      borderColor: agreed ? colors.primary : checkboxBorder,
                      backgroundColor: agreed ? colors.primary : 'transparent',
                    },
                  ]}
                >
                  {agreed ? <Feather name="check" size={14} color={colors.primaryForeground} /> : null}
                </View>
                <Text style={[styles.termsText, { color: colors.foreground }]}>
                  {t.agreePrefix}
                  <Text style={{ color: colors.primary }}>{t.termsOfService}</Text>
                  {t.agreeMid1}
                  <Text style={{ color: colors.primary }}>{t.privacyPolicy}</Text>
                  {t.agreeMid2}
                  <Text style={{ color: colors.primary }}>{t.communityGuidelines}</Text>.
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.continue}
                accessibilityState={{ disabled: !detailsReady || isCheckingPhone, busy: isCheckingPhone }}
                testID="register-continue-button"
                onPress={() => void handleContinueDetails()}
                disabled={!detailsReady || isCheckingPhone}
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: !detailsReady || isCheckingPhone ? 0.45 : pressed ? 0.88 : 1,
                    transform: [{ scale: pressed && detailsReady && !isCheckingPhone ? 0.985 : 1 }],
                  },
                ]}
              >
                {isCheckingPhone ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} accessibilityLabel={t.checkingPhone} />
                ) : (
                  <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>{t.continue}</Text>
                )}
              </Pressable>

              <SocialAuthButtons
                onGoogle={() => void handleGoogleRegister()}
                onApple={() => void handleAppleRegister()}
                loadingProvider={socialLoading}
              />

              <View style={styles.switchRow}>
                <Text style={[styles.switchText, { color: colors.mutedForeground }]}>{t.alreadyHaveAccount}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t.logIn}
                  testID="go-to-login-button"
                  onPress={onLogin}
                  hitSlop={10}
                  style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
                >
                  <Text style={[styles.switchAction, { color: colors.primary }]}>{t.logIn}</Text>
                </Pressable>
              </View>
            </View>
          </>
        ) : (
          <>
            <View style={styles.pinMain}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
                {t.createPinTitle}
              </Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                {t.createPinSubtitle}
              </Text>

              <PinField
                value={pin}
                onChange={(val) => {
                  setPin(val);
                  setError('');
                }}
                label={t.createPinTitle}
                testID="create-pin-input"
              />

              <View style={styles.confirmBlock} />

              <PinField
                label={t.confirmPinTitle}
                value={confirmPin}
                onChange={(val) => {
                  setConfirmPin(val);
                  setError('');
                }}
                error={pinMismatch ? t.pinsMismatch : undefined}
                testID="confirm-pin-input"
              />

              {error ? (
                <Text testID="register-error" style={[styles.error, { color: colors.destructive }]}>
                  {error}
                </Text>
              ) : null}
            </View>

            <View style={styles.footer}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.register}
                accessibilityState={{ disabled: !confirmReady || isSubmitting, busy: isSubmitting }}
                testID="register-button"
                onPress={submit}
                disabled={!confirmReady || isSubmitting}
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: !confirmReady || isSubmitting ? 0.45 : pressed ? 0.88 : 1,
                    transform: [{ scale: pressed && confirmReady && !isSubmitting ? 0.985 : 1 }],
                  },
                ]}
              >
                {isSubmitting ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>{t.register}</Text>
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
    marginTop: 48,
  },
  takenLogin: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingVertical: 4,
  },
  confirmBlock: {
    height: 22,
  },
  pinMain: {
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
  inputBox: {
    height: 54,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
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
  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 22,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  termsText: {
    flex: 1,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    lineHeight: 19,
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
