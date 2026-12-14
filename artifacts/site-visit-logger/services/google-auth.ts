import { NativeModules, Platform } from "react-native";

export type GoogleSignInResult = {
  idToken: string;
  displayName: string | null;
  phoneNumber: string | null;
};

type NativeGoogleAuthModules = {
  firebaseApp: typeof import("@react-native-firebase/app");
  firebaseAuth: typeof import("@react-native-firebase/auth");
  googleSignin: typeof import("@react-native-google-signin/google-signin");
};

function loadNativeModules(): NativeGoogleAuthModules | null {
  if (Platform.OS === "web") return null;
  // Expo Go does not bundle custom native modules like RNFBAppModule.
  if (!NativeModules.RNFBAppModule) return null;
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const firebaseApp = require("@react-native-firebase/app") as typeof import("@react-native-firebase/app");
    const firebaseAuth = require("@react-native-firebase/auth") as typeof import("@react-native-firebase/auth");
    const googleSignin = require("@react-native-google-signin/google-signin") as typeof import("@react-native-google-signin/google-signin");
    /* eslint-enable @typescript-eslint/no-require-imports */
    return { firebaseApp, firebaseAuth, googleSignin };
  } catch {
    return null;
  }
}

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (Platform.OS === "web") {
    throw new Error("Google sign-in is available in the Android and iOS app.");
  }
  const modules = loadNativeModules();
  if (!modules) {
    throw new Error(
      "Google sign-in requires a development or production app build (not available in Expo Go).",
    );
  }

  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  if (!webClientId) {
    throw new Error(
      "Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID before using Google sign-in.",
    );
  }

  const { GoogleSignin } = modules.googleSignin;
  const { getAuth, GoogleAuthProvider, signInWithCredential } = modules.firebaseAuth;

  GoogleSignin.configure({ webClientId });
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  if (GoogleSignin.hasPreviousSignIn()) await GoogleSignin.signOut();
  const response = await GoogleSignin.signIn();
  if (response.type !== "success") {
    throw new Error("Google sign-in was cancelled.");
  }
  const googleIdToken = response.data.idToken;
  if (!googleIdToken) {
    throw new Error(
      "Google did not return an ID token. Check the OAuth client setup.",
    );
  }

  const credential = GoogleAuthProvider.credential(googleIdToken);
  const result = await signInWithCredential(getAuth(), credential);
  return {
    idToken: await result.user.getIdToken(),
    displayName: result.user.displayName,
    phoneNumber: result.user.phoneNumber,
  };
}

export async function signOutGoogle(): Promise<void> {
  const modules = loadNativeModules();
  if (!modules) return;
  const { getApps } = modules.firebaseApp;
  if (getApps().length === 0) return;
  const { getAuth, signOut } = modules.firebaseAuth;
  const { GoogleSignin } = modules.googleSignin;
  const auth = getAuth();
  if (auth.currentUser) await signOut(auth);
  if (GoogleSignin.hasPreviousSignIn()) await GoogleSignin.signOut();
}
