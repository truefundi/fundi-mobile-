import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { formatPhone, groupDigits, nationalDigits, OTP_LENGTH, PIN_LENGTH, RESEND_AFTER_MS } from '@/constants/auth';
import { DEFAULT_COUNTRY, type Country } from '@/constants/countries';
import { AuthStepTransition, type TransitionDirection } from '@/components/auth/AuthStepTransition';
import { CountryPickerModal } from '@/components/auth/CountryPickerModal';
import { PinField } from '@/components/auth/PinField';
import { CountryFlag } from '@/components/ui/CountryFlag';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { useColors } from '@/hooks/useColors';
import { useCountdown } from '@/hooks/useCountdown';
import { cleanAndNormalizePhone, requestLoginOtp } from '@/lib/auth-api';
import { notify } from '@/lib/haptics';

type Props = {
  /** The account's phone when it is already known (signed in); otherwise the user types it. */
  phone?: string;
  /** Called once the new PIN is saved and the user is signed in with it. */
  onDone: () => void;
};

type ResetStage = 'phone' | 'code' | 'newPin' | 'confirmPin';

function errorText(problem: unknown, fallback: string) {
  return problem instanceof Error && problem.message ? problem.message : fallback;
}

/**
 * Forgotten PIN flow with 1 clean focused input per step and smooth transitions:
 * 1) Phone -> 2) SMS code -> 3) New 5-digit PIN -> 4) Confirm new PIN.
 */
export function PinResetFlow({ phone: knownPhone, onDone }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const { resetPin } = useAuth();

  const [stage, setStage] = useState<ResetStage>('phone');
  const [direction, setDirection] = useState<TransitionDirection>('forward');
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [digits, setDigits] = useState('');
  const [phone, setPhone] = useState(knownPhone ?? '');
  const [sentAt, setSentAt] = useState<string | null>(null);
  const [developmentOtp, setDevelopmentOtp] = useState<string | undefined>();
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'send' | 'reset' | null>(null);

  const fieldBg = isDark ? '#1c1c1e' : '#f1f5f9';
  const { remainingSeconds } = useCountdown(sentAt ?? new Date(0).toISOString(), RESEND_AFTER_MS);
  const minPhoneDigits = country.nationalDigits ? country.nationalDigits - 1 : 7;
  const typedPhone = `${country.dialCode}${digits.replace(/^0+/, '')}`;

  const goStage = (next: ResetStage, dir: TransitionDirection) => {
    setError('');
    setDirection(dir);
    setStage(next);
  };

  const sendCode = async (target: string) => {
    setBusy('send');
    setError('');
    try {
      const response = await requestLoginOtp(target);
      setPhone(cleanAndNormalizePhone(target));
      setSentAt(new Date().toISOString());
      setDevelopmentOtp(response.developmentOtp);
      setCode('');
      goStage('code', 'forward');
    } catch (problem) {
      setError(errorText(problem, 'We could not send a code. Try again.'));
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    if (code.length !== OTP_LENGTH) return setError(`Enter the ${OTP_LENGTH}-digit code from the SMS.`);
    if (pin.length !== PIN_LENGTH) return setError(`Choose a ${PIN_LENGTH}-digit PIN.`);
    if (pin !== confirm) return setError('PINs do not match.');
    setBusy('reset');
    setError('');
    try {
      await resetPin(phone, code, pin);
      await notify('success');
      onDone();
    } catch (problem) {
      setError(errorText(problem, 'We could not reset your PIN. Try again.'));
      await notify('error');
    } finally {
      setBusy(null);
    }
  };

  const phoneReady = Boolean(knownPhone) || digits.length >= minPhoneDigits;
  const codeReady = code.length === OTP_LENGTH;
  const pinReady = pin.length === PIN_LENGTH;
  const pinMismatch = confirm.length === PIN_LENGTH && pin !== confirm;
  const confirmReady = confirm.length === PIN_LENGTH && pin === confirm;

  return (
    <View style={styles.root}>
      <AuthStepTransition stepKey={stage} direction={direction} style={styles.stageContainer}>
        {stage === 'phone' ? (
          <>
            <View style={styles.main}>
              {knownPhone ? (
                <View style={[styles.phoneCard, { backgroundColor: fieldBg }]}>
                  <Feather name="message-square" size={18} color={colors.primary} />
                  <Text style={[styles.phoneCardText, { color: colors.foreground }]}>
                    We&apos;ll text a code to <Text style={styles.bold}>{formatPhone(knownPhone)}</Text>
                  </Text>
                </View>
              ) : (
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
                    <CountryFlag code={country.code} fallbackEmoji={country.flag} size={22} />
                  </Pressable>

                  <View style={[styles.phoneInputBox, { backgroundColor: fieldBg }]}>
                    <Text style={[styles.dialPrefix, { color: digits ? colors.foreground : colors.mutedForeground }]}>
                      {country.dialCode}
                    </Text>
                    <TextInput
                      accessibilityLabel="Phone number"
                      testID="reset-phone-input"
                      value={groupDigits(digits)}
                      onChangeText={(entered) => {
                        setDigits(nationalDigits(entered, country.nationalDigits));
                        setError('');
                      }}
                      placeholder={country.sampleNumber ?? '789 534 491'}
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="phone-pad"
                      textContentType="telephoneNumber"
                      autoComplete="tel"
                      style={[styles.textInput, { color: colors.foreground }]}
                    />
                  </View>
                </View>
              )}

              {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
            </View>

            <View style={styles.footer}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send code"
                testID="reset-send-code"
                disabled={!phoneReady || busy === 'send'}
                onPress={() => void sendCode(knownPhone ?? typedPhone)}
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: !phoneReady || busy === 'send' ? 0.45 : pressed ? 0.88 : 1,
                  },
                ]}
              >
                {busy === 'send' ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>Continue</Text>
                )}
              </Pressable>
            </View>
          </>
        ) : stage === 'code' ? (
          <>
            <View style={styles.main}>
              <Text style={[styles.stepTitle, { color: colors.foreground }]}>Enter SMS code</Text>
              <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                Enter the {OTP_LENGTH}-digit code sent to {formatPhone(phone)}.
              </Text>

              <PinField
                value={code}
                onChange={(value) => {
                  setCode(value);
                  setError('');
                }}
                length={OTP_LENGTH}
                masked={false}
                testID="reset-code-input"
              />

              <View style={styles.inlineLinks}>
                {!knownPhone ? (
                  <Pressable onPress={() => goStage('phone', 'back')} hitSlop={8} testID="reset-change-number">
                    <Text style={[styles.link, { color: colors.mutedForeground }]}>Change number</Text>
                  </Pressable>
                ) : (
                  <View />
                )}
                <Pressable
                  onPress={() => void sendCode(phone)}
                  disabled={remainingSeconds > 0 || busy !== null}
                  hitSlop={8}
                  testID="reset-resend"
                >
                  <Text style={[styles.link, { color: remainingSeconds > 0 ? colors.mutedForeground : colors.primary }]}>
                    {remainingSeconds > 0 ? `Resend in ${remainingSeconds}s` : 'Resend code'}
                  </Text>
                </Pressable>
              </View>

              {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
            </View>

            <View style={styles.footer}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continue"
                disabled={!codeReady}
                onPress={() => goStage('newPin', 'forward')}
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: !codeReady ? 0.45 : pressed ? 0.88 : 1,
                  },
                ]}
              >
                <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>Continue</Text>
              </Pressable>
            </View>
          </>
        ) : stage === 'newPin' ? (
          <>
            <View style={styles.main}>
              <Text style={[styles.stepTitle, { color: colors.foreground }]}>Create new PIN</Text>
              <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                Choose a new {PIN_LENGTH}-digit PIN for your account.
              </Text>

              <PinField
                value={pin}
                onChange={(value) => {
                  setPin(value);
                  setError('');
                }}
                testID="reset-new-pin"
              />

              <Pressable onPress={() => goStage('code', 'back')} hitSlop={8} style={styles.backLink}>
                <Text style={[styles.link, { color: colors.mutedForeground }]}>Back to SMS code</Text>
              </Pressable>
            </View>

            <View style={styles.footer}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continue"
                disabled={!pinReady}
                onPress={() => {
                  setConfirm('');
                  goStage('confirmPin', 'forward');
                }}
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: !pinReady ? 0.45 : pressed ? 0.88 : 1,
                  },
                ]}
              >
                <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>Continue</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <>
            <View style={styles.main}>
              <Text style={[styles.stepTitle, { color: colors.foreground }]}>Confirm new PIN</Text>
              <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                Re-enter your new {PIN_LENGTH}-digit PIN to confirm.
              </Text>

              <PinField
                value={confirm}
                onChange={(value) => {
                  setConfirm(value);
                  setError('');
                }}
                error={pinMismatch ? 'PINs do not match' : undefined}
                testID="reset-confirm-pin"
              />

              <Pressable onPress={() => goStage('newPin', 'back')} hitSlop={8} style={styles.backLink}>
                <Text style={[styles.link, { color: colors.mutedForeground }]}>Change PIN</Text>
              </Pressable>

              {error ? (
                <Text testID="reset-error" style={[styles.error, { color: colors.destructive }]}>
                  {error}
                </Text>
              ) : null}
            </View>

            <View style={styles.footer}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reset PIN"
                testID="reset-submit"
                disabled={!confirmReady || busy === 'reset'}
                onPress={() => void submit()}
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: !confirmReady || busy === 'reset' ? 0.45 : pressed ? 0.88 : 1,
                  },
                ]}
              >
                {busy === 'reset' ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>Reset PIN</Text>
                )}
              </Pressable>
            </View>
          </>
        )}
      </AuthStepTransition>

      <CountryPickerModal
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        onSelect={(next) => {
          setCountry(next);
          setError('');
        }}
        selectedCountry={country}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  stageContainer: { flex: 1, justifyContent: 'space-between' },
  main: { marginTop: 18 },
  stepTitle: { fontFamily: 'Inter_700Bold', fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  stepSubtitle: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, marginTop: 6, marginBottom: 24 },
  phoneCard: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, padding: 16 },
  phoneCardText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20 },
  bold: { fontFamily: 'Inter_700Bold' },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flagBox: { width: 68, height: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  phoneInputBox: { flex: 1, height: 54, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16 },
  dialPrefix: { fontFamily: 'Inter_500Medium', fontSize: 16 },
  textInput: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 16, height: '100%' },
  inlineLinks: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 18 },
  backLink: { alignSelf: 'flex-end', marginTop: 18, paddingVertical: 4 },
  link: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 18, marginTop: 14 },
  footer: { marginTop: 'auto', paddingTop: 28 },
  primaryButton: { width: '100%', height: 54, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, letterSpacing: 0.1 },
});
