import React, { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { AuthStepTransition, type TransitionDirection } from '@/components/auth/AuthStepTransition';
import { LoginStep } from '@/components/auth/LoginStep';
import { RegisterStep } from '@/components/auth/RegisterStep';
import { WelcomeStep } from '@/components/auth/WelcomeStep';
import { OtpStep } from '@/components/auth/OtpStep';
import { PinResetFlow } from '@/components/auth/PinResetFlow';
import { BackButton } from '@/components/ui/BackButton';
import { PageHeading } from '@/components/ui/PageHeading';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';

type Step = "welcome" | "register" | "login" | "reset";

/**
 * Sign In Screen: Welcome, Real Backend Registration & Login with smooth
 * directional transitions between steps.
 */
export default function SignInScreen() {
  const colors = useColors();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { verification } = useAuth();
  const [step, setStep] = useState<Step>('welcome');
  const [direction, setDirection] = useState<TransitionDirection>('forward');

  const navigateStep = (next: Step, dir: TransitionDirection) => {
    setDirection(dir);
    setStep(next);
  };

  const activeKey = verification ? 'otp' : step;

  return (
    <View style={[styles.screen, { backgroundColor: activeKey === 'welcome' ? '#000000' : colors.background }]}>
      <AuthStepTransition stepKey={activeKey} direction={direction}>
        {verification ? (
          <KeyboardAwareScrollViewCompat
            contentContainerStyle={[
              styles.content,
              {
                paddingTop: Platform.OS === 'web' ? 24 : insets.top + 20,
                paddingBottom: Platform.OS === 'web' ? 36 : insets.bottom + 28,
              },
            ]}
            showsVerticalScrollIndicator={false}
          >
            <OtpStep verification={verification} />
          </KeyboardAwareScrollViewCompat>
        ) : step === 'welcome' ? (
          <WelcomeStep
            onRegister={() => navigateStep('register', 'forward')}
            onLogin={() => navigateStep('login', 'forward')}
          />
        ) : (
          <KeyboardAwareScrollViewCompat
            contentContainerStyle={[
              styles.content,
              {
                paddingTop: Platform.OS === 'web' ? 24 : insets.top + 20,
                paddingBottom: Platform.OS === 'web' ? 36 : insets.bottom + 28,
              },
            ]}
            showsVerticalScrollIndicator={false}
          >
            {step === 'reset' ? (
              <View style={styles.step}>
                <BackButton onPress={() => navigateStep('login', 'back')} testID="reset-back-button" />
                <PageHeading
                  eyebrow={t.forgotPin}
                  title={t.common.resetYourPin}
                  subtitle={t.common.resetPinSubtitle}
                  style={styles.heading}
                />
                <PinResetFlow onDone={() => undefined} />
              </View>
            ) : step === 'login' ? (
              <LoginStep
                onBack={() => navigateStep('welcome', 'back')}
                onRegister={() => navigateStep('register', 'forward')}
                onForgotPin={() => navigateStep('reset', 'forward')}
              />
            ) : (
              <RegisterStep
                onBack={() => navigateStep('welcome', 'back')}
                onLogin={() => navigateStep('login', 'forward')}
              />
            )}
          </KeyboardAwareScrollViewCompat>
        )}
      </AuthStepTransition>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 20, flexGrow: 1 },
  step: { flex: 1 },
  heading: { marginTop: 14, marginBottom: 8 },
  resetCard: { borderWidth: 1, borderRadius: 24, padding: 18, marginTop: 8 },
});
