import { Platform } from "react-native";
import { getApps } from "@react-native-firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signOut,
} from "@react-native-firebase/auth";
import { GoogleSignin } from "@react-native-google-signin/google-signin";

export type GoogleSignInResult = {
  idToken: string;
  displayName: string | null;
  phoneNumber: string | null;
};

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (Platform.OS === "web") {
    throw new Error("Google sign-in is available in the Android and iOS app.");
  }
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  if (!webClientId) {
    throw new Error(
      "Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID before using Google sign-in.",
    );
  }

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
  if (getApps().length === 0) return;
  const auth = getAuth();
  if (auth.currentUser) await signOut(auth);
  if (GoogleSignin.hasPreviousSignIn()) await GoogleSignin.signOut();
}
