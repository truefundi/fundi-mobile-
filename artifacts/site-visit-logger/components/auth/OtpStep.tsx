import { notify } from '@/lib/haptics';
import React, { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, type TextInputInstance, View } from 'react-native';
import { formatPhone, OTP_LENGTH, RESEND_AFTER_MS } from '@/constants/auth';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
import { PageHeading } from '@/components/ui/PageHeading';
import { useAuth, type Verification } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { useCountdown } from '@/hooks/useCountdown';

/** The last step of registration: the OTP sent by the API to the account phone. */
export function OtpStep({ verification }: { verification: Verification }) {
  const colors = useColors();
  const { verifyCode, resendCode, cancelVerification } = useAuth();
  const input = useRef<TextInputInstance>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);

  const { remainingSeconds } = useCountdown(verification.sentAt, RESEND_AFTER_MS);
  const canResend = remainingSeconds === 0;

  const submit = async (entered: string) => {
    if (isVerifying) return;
    setIsVerifying(true);
    setError('');
    try {
      await verifyCode(entered);
      await notify('success');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'We could not check that code. Try again.');
      setCode('');
      await notify('error');
      input.current?.focus();
    } finally {
      setIsVerifying(false);
    }
  };

  const resend = async () => {
    setIsResending(true);
    setError('');
    setCode('');
    try {
      await resendCode();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'We could not send a new code. Try again.');
    } finally {
      setIsResending(false);
    }
  };

  return (
    <View style={styles.step}>
      <BackButton onPress={cancelVerification} testID="verify-back-button" />

      <PageHeading
        eyebrow={verification.intent === 'login' ? 'Welcome back' : 'Step 2 of 2'}
        title={verification.intent === 'login' ? 'Confirm it is you' : 'Verify your number'}
        subtitle={`Enter the ${OTP_LENGTH}-digit code we sent to`}
        style={styles.heading}
      />
      <Text style={[styles.phone, { color: colors.foreground }]}>{formatPhone(verification.phone)}</Text>
      {verification.developmentOtp ? (
        <View
          accessibilityRole="text"
          testID="development-otp"
          style={[styles.developmentOtp, { backgroundColor: colors.warningMuted }]}
        >
          <Text style={[styles.developmentOtpLabel, { color: colors.foreground }]}>
            Development OTP
          </Text>
          <Text selectable style={[styles.developmentOtpCode, { color: colors.foreground }]}>
            {verification.developmentOtp}
          </Text>
          <Text style={[styles.developmentOtpHint, { color: colors.mutedForeground }]}>
            This code is shown only when the API uses development console SMS.
          </Text>
        </View>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Enter the ${OTP_LENGTH} digit code`}
        onPress={() => input.current?.focus()}
        style={styles.cellRow}
      >
        {Array.from({ length: OTP_LENGTH }).map((_, index) => {
          const digit = code[index] ?? '';
          const active = index === code.length;
          return (
            <View
              key={index}
              style={[
                styles.cell,
                {
                  backgroundColor: colors.card,
                  borderColor: error ? colors.destructive : active ? colors.primary : colors.border,
                },
              ]}
            >
              <Text style={[styles.cellText, { color: colors.foreground }]}>{digit}</Text>
            </View>
          );
        })}
        <AppTextInput
          ref={input}
          accessibilityLabel="Verification code"
          testID="otp-input"
          value={code}
          onChangeText={(value) => {
            const digits = value.replace(/\D/g, '').slice(0, OTP_LENGTH);
            setCode(digits);
            setError('');
            if (digits.length === OTP_LENGTH) submit(digits);
          }}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          maxLength={OTP_LENGTH}
          autoFocus={Platform.OS !== 'web'}
          caretHidden
          style={styles.hiddenInput}
        />
      </Pressable>

      {error ? <Text testID="otp-error" style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}

      <Button
        label="Verify"
        onPress={() => submit(code)}
        disabled={code.length !== OTP_LENGTH}
        loading={isVerifying}
        testID="verify-code-button"
        style={styles.primaryButton}
      />

      <View style={styles.resendRow}>
        {canResend ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Send a new code" testID="resend-code-button" onPress={resend} disabled={isResending} hitSlop={10}>
            <Text style={[styles.resendAction, { color: colors.primary }]}>{isResending ? 'Sending…' : 'Send a new code'}</Text>
          </Pressable>
        ) : (
          <Text style={[styles.resendWait, { color: colors.mutedForeground }]}>You can ask for a new code in {remainingSeconds}s</Text>
        )}
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel="Use another number" testID="use-another-number-button" onPress={cancelVerification} hitSlop={8} style={styles.changeRow}>
        <Text style={[styles.changeText, { color: colors.mutedForeground }]}>Wrong number? </Text>
        <Text style={[styles.changeAction, { color: colors.primary }]}>Use another one</Text>
      </Pressable>

      {__DEV__ && (
        <View style={styles.devBox}>
          <Text style={[styles.devText, { color: colors.mutedForeground }]}>
            DEV MODE: Check your backend terminal for the 6-digit OTP code (SMS mode: console).
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  step: { flex: 1 },
  heading: { marginTop: 14 },
  phone: { fontFamily: 'Inter_700Bold', fontSize: 16, marginTop: 4 },
  cellRow: { flexDirection: 'row', gap: 10, marginTop: 26 },
  // Cells share the row width, so a 320pt phone still fits all of them.
  cell: { flex: 1, height: 62, maxWidth: 72, borderWidth: 1.5, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  cellText: { fontFamily: 'Inter_700Bold', fontSize: 26 },
  // Covers the cells so a tap anywhere on the row opens the keypad.
  hiddenInput: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0, color: 'transparent' },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 18, marginTop: 12 },
  primaryButton: { marginTop: 20 },
  resendRow: { alignItems: 'center', marginTop: 18, minHeight: 20 },
  resendAction: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  resendWait: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  changeRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 14, paddingVertical: 6 },
  changeText: { fontFamily: 'Inter_400Regular', fontSize: 14 },
  changeAction: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  devBox: { marginTop: 24, padding: 12, borderRadius: 10, backgroundColor: 'rgba(249, 115, 22, 0.08)', alignItems: 'center' },
  devText: { fontFamily: 'Inter_500Medium', fontSize: 12, textAlign: 'center', lineHeight: 16 },
});
