import { Platform } from 'react-native';

export type AppleSignInResult = {
  idToken: string;
  displayName: string | null;
};

/**
 * Lazy-loads `expo-apple-authentication` when available on iOS builds so
 * Android, web, and Expo Go never crash on startup.
 */
export async function signInWithApple(): Promise<AppleSignInResult> {
  if (Platform.OS !== 'ios') {
    throw new Error('Sign in with Apple is available on iPhone and iPad.');
  }

  let appleAuth: any;
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    appleAuth = require('expo-apple-authentication');
    /* eslint-enable @typescript-eslint/no-require-imports */
  } catch {
    throw new Error(
      'Sign in with Apple requires an iOS development or production build with expo-apple-authentication installed.',
    );
  }

  const available = await appleAuth.isAvailableAsync?.();
  if (!available) {
    throw new Error('Sign in with Apple is not available on this device.');
  }

  const credential = await appleAuth.signInAsync({
    requestedScopes: [
      appleAuth.AppleAuthenticationScope.FULL_NAME,
      appleAuth.AppleAuthenticationScope.EMAIL,
    ],
  });

  if (!credential?.identityToken) {
    throw new Error('Apple did not return an identity token.');
  }

  const parts = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean);
  return {
    idToken: credential.identityToken,
    displayName: parts.length ? parts.join(' ') : null,
  };
}
