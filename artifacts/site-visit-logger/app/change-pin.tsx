import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthStepTransition, type TransitionDirection } from '@/components/auth/AuthStepTransition';
import { PinField } from '@/components/auth/PinField';
import { PinResetFlow } from '@/components/auth/PinResetFlow';
import { Button } from '@/components/ui/Button';
import { StageScreen } from '@/components/ui/StageScreen';
import { PIN_LENGTH } from '@/constants/auth';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { changePin } from '@/lib/auth-api';
import { notify } from '@/lib/haptics';

type ChangeStage = 'current' | 'next' | 'confirm';

/**
 * Reached from Settings. Step-by-step PIN change (current -> new -> confirm)
 * matching the clean 1-PIN-per-screen design, or SMS reset fallback.
 */
export default function ChangePinScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { account } = useAuth();
  const { mode: initialMode } = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<'change' | 'reset'>(initialMode === 'reset' ? 'reset' : 'change');

  const [stage, setStage] = useState<ChangeStage>('current');
  const [direction, setDirection] = useState<TransitionDirection>('forward');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

  if (!account) return null;

  const goStage = (target: ChangeStage, dir: TransitionDirection) => {
    setError('');
    setDirection(dir);
    setStage(target);
  };

  const handleBack = () => {
    if (stage === 'confirm') {
      setConfirm('');
      goStage('next', 'back');
      return;
    }
    if (stage === 'next') {
      goStage('current', 'back');
      return;
    }
    goBack();
  };

  const handleContinueCurrent = () => {
    if (current.length !== PIN_LENGTH) return;
    goStage('next', 'forward');
  };

  const handleContinueNext = () => {
    if (next.length !== PIN_LENGTH) return;
    if (next === current) {
      setError('Choose a PIN different from your current one.');
      return;
    }
    setConfirm('');
    goStage('confirm', 'forward');
  };

  const submit = async () => {
    if (next !== confirm) return setError('The two new PINs do not match.');
    if (next === current) return setError('Choose a PIN different from your current one.');
    setBusy(true);
    setError('');
    try {
      await changePin(current, next);
      await notify('success');
      setDone('Your PIN was changed. Use the new one next time you sign in.');
    } catch (problem) {
      setError(problem instanceof Error && problem.message ? problem.message : 'We could not change your PIN. Try again.');
      setCurrent('');
      setNext('');
      setConfirm('');
      goStage('current', 'back');
      await notify('error');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <StageScreen
        eyebrow="Security"
        title="PIN updated"
        subtitle={done}
        onBack={goBack}
        footer={<Button label="Back to settings" onPress={goBack} testID="pin-done-button" />}
      >
        <View />
      </StageScreen>
    );
  }

  if (mode === 'reset') {
    return (
      <StageScreen
        eyebrow="Security"
        title="Reset your PIN"
        subtitle="We'll text a code to your phone. Enter it with a new PIN. Any other device signed in to this account will be signed out."
        onBack={() => (initialMode === 'reset' ? goBack() : setMode('change'))}
      >
        <PinResetFlow
          phone={account.phone}
          onDone={() => setDone('Your PIN was reset. Use the new one next time you sign in.')}
        />
      </StageScreen>
    );
  }

  const currentReady = current.length === PIN_LENGTH;
  const nextReady = next.length === PIN_LENGTH;
  const pinMismatch = confirm.length === PIN_LENGTH && next !== confirm;
  const confirmReady = confirm.length === PIN_LENGTH && next === confirm;

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: colors.background,
          paddingTop: Platform.OS === 'web' ? 24 : insets.top + 20,
          paddingBottom: Platform.OS === 'web' ? 36 : insets.bottom + 24,
        },
      ]}
    >
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={handleBack}
          hitSlop={12}
          style={({ pressed }) => [styles.backBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Feather name="chevron-left" size={28} color={colors.foreground} />
        </Pressable>
      </View>

      <AuthStepTransition stepKey={stage} direction={direction} style={styles.stageContainer}>
        {stage === 'current' ? (
          <>
            <View style={styles.main}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
                Enter current PIN
              </Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                Enter your current {PIN_LENGTH}-digit PIN to continue.
              </Text>

              <PinField
                value={current}
                onChange={(value) => {
                  setCurrent(value);
                  setError('');
                }}
                testID="change-pin-current"
              />

              <Pressable
                accessibilityRole="button"
                testID="change-pin-forgot"
                onPress={() => {
                  setMode('reset');
                  setError('');
                }}
                hitSlop={10}
                style={({ pressed }) => [styles.forgotRow, { opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={[styles.forgotText, { color: colors.primary }]}>Forgot PIN?</Text>
              </Pressable>

              {error ? (
                <Text testID="change-pin-error" style={[styles.error, { color: colors.destructive }]}>
                  {error}
                </Text>
              ) : null}
            </View>

            <View style={styles.footer}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continue"
                disabled={!currentReady}
                onPress={handleContinueCurrent}
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: !currentReady ? 0.45 : pressed ? 0.88 : 1,
                  },
                ]}
              >
                <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>Continue</Text>
              </Pressable>
            </View>
          </>
        ) : stage === 'next' ? (
          <>
            <View style={styles.main}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
                Create new PIN
              </Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                Choose a new {PIN_LENGTH}-digit PIN for your account.
              </Text>

              <PinField
                value={next}
                onChange={(value) => {
                  setNext(value);
                  setError('');
                }}
                testID="change-pin-new"
              />

              {error ? (
                <Text testID="change-pin-error" style={[styles.error, { color: colors.destructive }]}>
                  {error}
                </Text>
              ) : null}
            </View>

            <View style={styles.footer}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continue"
                disabled={!nextReady}
                onPress={handleContinueNext}
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: !nextReady ? 0.45 : pressed ? 0.88 : 1,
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
              <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
                Confirm new PIN
              </Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                Re-enter your new {PIN_LENGTH}-digit PIN to confirm.
              </Text>

              <PinField
                value={confirm}
                onChange={(value) => {
                  setConfirm(value);
                  setError('');
                }}
                error={pinMismatch ? 'PINs do not match' : undefined}
                testID="change-pin-confirm"
              />

              {error ? (
                <Text testID="change-pin-error" style={[styles.error, { color: colors.destructive }]}>
                  {error}
                </Text>
              ) : null}
            </View>

            <View style={styles.footer}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save new PIN"
                testID="change-pin-submit"
                disabled={!confirmReady || busy}
                onPress={() => void submit()}
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: !confirmReady || busy ? 0.45 : pressed ? 0.88 : 1,
                  },
                ]}
              >
                {busy ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>Save new PIN</Text>
                )}
              </Pressable>
            </View>
          </>
        )}
      </AuthStepTransition>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 20 },
  topBar: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
  backBtn: { marginLeft: -8, padding: 4 },
  stageContainer: { flex: 1, justifyContent: 'space-between' },
  main: { marginTop: 64 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 24, lineHeight: 30, letterSpacing: -0.4 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, marginTop: 8, marginBottom: 24 },
  forgotRow: { alignSelf: 'flex-end', marginTop: 18, paddingVertical: 4 },
  forgotText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 18, marginTop: 14 },
  footer: { marginTop: 'auto', paddingTop: 28 },
  primaryButton: { width: '100%', height: 54, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, letterSpacing: 0.1 },
});
