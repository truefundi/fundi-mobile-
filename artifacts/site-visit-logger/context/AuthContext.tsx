import AsyncStorage from '@react-native-async-storage/async-storage';
import { unregisterPushNotifications } from '@/lib/push-notifications';
import React, { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { normaliseName, PHONE_RULE } from '@/constants/auth';
import { DEFAULT_LOCATION } from '@/constants/profile';
import { jobsKey, PENDING_KEY, phoneScopedKeys, workKey } from '@/constants/storage';
import {
  cleanAndNormalizePhone,
  deleteCurrentAccount,
  getCachedUser,
  loginWithPin,
  logout as logoutApi,
  refreshTokens,
  register as registerApi,
  registerWithPin,
  requestLoginOtp,
  resendOtp,
  resetPin as resetPinApi,
  restoreSession,
  setCachedUser,
  switchUserRole,
  verifyOtp,
  type ApiUser,
} from '@/lib/auth-api';

/** A registered customer or technician. */
export type Account = {
  id: string;
  phone: string;
  name: string;
  email?: string | null;
  role?: "CUSTOMER" | "TECHNICIAN";
  location: string;
  createdAt: string;
  role: string;
};

export type Verification = {
  phone: string;
  intent: 'register' | 'login';
  sentAt: string;
};

export type GoogleRegistrationDraft = GoogleSignInResult;

type ApiUser = {
  id: string;
  fullName: string;
  phoneNumber: string | null;
  email?: string | null;
  role?: "CUSTOMER" | "TECHNICIAN";
};

type TokenPair = {
  user: ApiUser;
  accessToken: string;
  refreshToken: string;
};

type StoredSession = { account: Account };
type StoredTokens = Pick<TokenPair, "accessToken" | "refreshToken">;

type AuthContextValue = {
  account: Account | null;
  /** Verification state for 6-digit OTP confirmation. */
  verification: Verification | null;
  /** False until stored session has been checked. */
  isHydrated: boolean;
  /** Creates an account with Full Name, Phone, and optional role/email, then dispatches verification OTP. */
  register: (
    name: string,
    phone: string,
    emailOrPin?: string,
    role?: 'CUSTOMER' | 'TECHNICIAN',
  ) => Promise<void>;
  /** Requests a 6-digit login OTP for the registered phone number. */
  login: (phone: string, optionalPin?: string) => Promise<void>;
  /** Explicitly sends a 6-digit login SMS OTP code. */
  loginWithOtp: (phone: string) => Promise<void>;
  /** Updates the active account role (e.g. promoting to TECHNICIAN). */
  updateRole: (role: 'CUSTOMER' | 'TECHNICIAN') => Promise<void>;
  /** Resends the pending 6-digit OTP code. */
  resendCode: () => Promise<void>;
  /** Verifies the 6-digit code with the backend. */
  verifyCode: (entered: string) => Promise<void>;
  /** Cancels the ongoing verification and returns to the initial auth screen. */
  cancelVerification: () => Promise<void>;
  /** Replaces a forgotten PIN with the SMS code, then signs in with the new session. */
  resetPin: (phone: string, code: string, newPin: string) => Promise<void>;
  /**
   * Switches the signed-in account to a phone number the server has just
   * verified by SMS, carrying this device's saved data over to the new number.
   */
  adoptVerifiedPhone: (phone: string) => Promise<void>;
  /** Ends the session by revoking the refresh token and clearing local tokens. */
  signOut: () => Promise<void>;
  /** Permanently deletes the account on the backend. */
  deleteAccount: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function accountFromApi(user: ApiUser): Account {
  return {
    id: user.id,
    phone: user.phoneNumber,
    name: user.fullName,
    location: DEFAULT_LOCATION,
    createdAt: user.createdAt ?? new Date().toISOString(),
    role: user.role,
  };
}

function toAccount(user: ApiUser): Account {
  return {
    id: user.id,
    phone: user.phoneNumber,
    name: user.fullName,
    email: user.email ?? null,
    role: user.role,
    location: DEFAULT_LOCATION,
    createdAt: new Date().toISOString(),
  };
}

async function moveAccountStorage(previousKey: string, nextKey: string) {
  if (previousKey === nextKey) return;
  const previous = [jobsKey(previousKey), workKey(previousKey)] as const;
  const next = [jobsKey(nextKey), workKey(nextKey)] as const;
  const values = await AsyncStorage.multiGet([...previous, ...next]);
  const stored = new Map(values);
  const moves = previous.flatMap((key, index) => {
    const value = stored.get(key);
    return value !== null && value !== undefined && stored.get(next[index]) == null
      ? [[next[index], value] as [string, string]]
      : [];
  });
  if (moves.length) {
    await AsyncStorage.multiSet(moves);
    await AsyncStorage.multiRemove(
      previous.filter((key, index) => moves.some(([nextKey]) => nextKey === next[index])),
    );
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const tokensRef = useRef<StoredTokens | null>(null);
  const refreshPromiseRef = useRef<Promise<StoredTokens> | null>(null);

  const updateTokens = useCallback((nextTokens: StoredTokens | null) => {
    tokensRef.current = nextTokens;
    setTokens(nextTokens);
  }, []);

  useEffect(() => {
    let mounted = true;
    const hydrate = async () => {
      try {
        const rawPending = await AsyncStorage.getItem(PENDING_KEY);
        if (rawPending) {
          try {
            const parsed = JSON.parse(rawPending) as Verification;
            if (parsed?.phone && parsed?.sentAt) {
              if (mounted) setVerification(parsed);
            }
          } catch {}
        }

        const user = await restoreSession();
        if (mounted) {
          setAccount(user ? accountFromApi(user) : null);
          if (user) {
            setVerification(null);
            await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
          }
        }
      } catch {
        if (mounted) setAccount(null);
      } finally {
        if (mounted) setIsHydrated(true);
      }
    };
    void hydrate();
    return () => {
      mounted = false;
    };
  }, [updateTokens]);

  const register = useCallback(
    async (
      nameInput: string,
      phoneInput: string,
      emailOrPin?: string,
      role: 'CUSTOMER' | 'TECHNICIAN' = 'CUSTOMER',
    ) => {
      const name = normaliseName(nameInput);
      if (!name) throw new Error('Enter your full name (first and last name).');
      const cleanPhone = phoneInput.trim();
      if (!cleanPhone || cleanPhone.length < 7) throw new Error(PHONE_RULE);

      const isPin = emailOrPin && /^\d{4,6}$/.test(emailOrPin.trim());
      if (isPin && role === 'CUSTOMER') {
        const session = await registerWithPin(name, cleanPhone, emailOrPin.trim());
        setAccount(accountFromApi(session.user));
        setVerification(null);
        await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
        return;
      }

      const email = emailOrPin && emailOrPin.includes('@') ? emailOrPin : undefined;

      const res = await registerApi(name, cleanPhone, email, role);
      const pending: Verification = {
        phone: res.phoneNumber,
        intent: 'register',
        sentAt: new Date().toISOString(),
      };
      setVerification(pending);
      await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending)).catch(() => undefined);
    },
    [],
  );

  const login = useCallback(async (phoneInput: string, optionalPin?: string) => {
    const cleanPhone = phoneInput.trim();
    if (!cleanPhone || cleanPhone.length < 7) throw new Error(PHONE_RULE);

    if (optionalPin && /^\d{4,6}$/.test(optionalPin.trim())) {
      const session = await loginWithPin(cleanPhone, optionalPin.trim());
      setAccount(accountFromApi(session.user));
      setVerification(null);
      await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
      return;
    }

    await requestLoginOtp(cleanPhone);
    const normalized = cleanAndNormalizePhone(cleanPhone);
    const pending: Verification = {
      phone: normalized,
      intent: 'login',
      sentAt: new Date().toISOString(),
    };
    setVerification(pending);
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending)).catch(() => undefined);
  }, []);

  const loginWithOtp = useCallback(async (phoneInput: string) => {
    const cleanPhone = phoneInput.trim();
    if (!cleanPhone || cleanPhone.length < 7) throw new Error(PHONE_RULE);

    await requestLoginOtp(cleanPhone);
    const normalized = cleanAndNormalizePhone(cleanPhone);
    const pending: Verification = {
      phone: normalized,
      intent: 'login',
      sentAt: new Date().toISOString(),
    };
    setVerification(pending);
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending)).catch(() => undefined);
  }, []);

  const updateRole = useCallback(
    async (newRole: 'CUSTOMER' | 'TECHNICIAN') => {
      if (!account) return;
      await switchUserRole(newRole);
      setAccount((prev) => (prev ? { ...prev, role: newRole } : null));
    },
    [account],
  );

  const startGoogleRegistration = useCallback(async () => {
    const googleAccount = await signInWithGoogle();
    try {
      const result = await fundiApi<TokenPair>("/api/v1/auth/google/login", {
        body: { idToken: googleAccount.idToken },
      });
      await persistSession(result);
      return null;
    } catch (error) {
      if (error instanceof FundiApiError && error.status === 404) {
        return googleAccount;
      }
      try {
        await signOutGoogle();
      } catch (signOutError) {
        console.error(
          "Could not clear the Firebase client session.",
          signOutError,
        );
      }
      throw error;
    }
  }, [persistSession]);

  const completeGoogleRegistration = useCallback(
    async (
      draft: GoogleRegistrationDraft,
      nameInput: string,
      phoneInput?: string,
    ) => {
      const name = normaliseName(nameInput);
      if (!name) throw new Error("Enter your first and last name.");
      const trimmedPhone = phoneInput?.trim();
      const phone = trimmedPhone ? normalisePhone(trimmedPhone) : undefined;
      if (trimmedPhone && !phone) throw new Error(PHONE_RULE);

      try {
        const result = await fundiApi<TokenPair>(
          "/api/v1/auth/google/register",
          {
            body: {
              idToken: draft.idToken,
              fullName: name,
              ...(phone ? { phoneNumber: phone } : {}),
            },
          },
        );
        await persistSession(result);
      } catch (error) {
        try {
          await signOutGoogle();
        } catch (signOutError) {
          console.error(
            "Could not clear the Firebase client session.",
            signOutError,
          );
        }
        throw error;
      }
    },
    [persistSession],
  );

  const googleLogin = useCallback(async () => {
    const { idToken } = await signInWithGoogle();
    const result = await fundiApi<TokenPair>("/api/v1/auth/google/login", {
      body: { idToken },
    });
    await persistSession(result);
  }, [persistSession]);

  const linkGoogleAccount = useCallback(async () => {
    if (!account) throw new Error("Sign in before linking a Google account.");
    const { idToken } = await signInWithGoogle();
    try {
      await authenticatedRequest("/api/v1/users/me/google-account", {
        method: "POST",
        body: { idToken },
      });
    } catch (error) {
      try {
        await signOutGoogle();
      } catch (signOutError) {
        console.error(
          "Could not clear the Firebase client session after Google linking failed.",
          signOutError,
        );
      }
      throw error;
    }
  }, [account, authenticatedRequest]);

  const resendCode = useCallback(async () => {
    if (!verification) throw new Error('No pending verification found.');
    await resendOtp(verification.phone);
    const updated: Verification = {
      ...verification,
      sentAt: new Date().toISOString(),
    };
    setVerification(updated);
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(updated)).catch(() => undefined);
  }, [verification]);

  const verifyCode = useCallback(
    async (entered: string) => {
      if (!verification) {
        throw new Error('No verification is pending. Please request a new code.');
      }
      const cleanCode = entered.trim();
      if (cleanCode.length !== 6) {
        throw new Error('Please enter the full 6-digit verification code.');
      }

      const session = await verifyOtp(verification.phone, cleanCode);
      setAccount(accountFromApi(session.user));
      setVerification(null);
      await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
    },
    [verification],
  );

  const resetPin = useCallback(async (phone: string, code: string, newPin: string) => {
    const session = await resetPinApi(phone, code, newPin);
    setAccount(accountFromApi(session.user));
    setVerification(null);
    await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
  }, []);

  const adoptVerifiedPhone = useCallback(
    async (phoneInput: string) => {
      if (!account) return;
      const next = cleanAndNormalizePhone(phoneInput);
      const previous = account.phone;
      if (!next || next === previous) return;
      // Jobs, the technician application and the profile are stored per number; move them first
      // so the screens reload the same data under the new number.
      const nextKeys = phoneScopedKeys(next);
      for (const [index, from] of phoneScopedKeys(previous).entries()) {
        const to = nextKeys[index];
        const saved = await AsyncStorage.getItem(from).catch(() => null);
        if (saved !== null) {
          await AsyncStorage.setItem(to, saved).catch(() => undefined);
          await AsyncStorage.removeItem(from).catch(() => undefined);
        }
      }
      const cached = await getCachedUser().catch(() => null);
      if (cached) await setCachedUser({ ...cached, phoneNumber: next }).catch(() => undefined);
      setAccount((current) => (current ? { ...current, phone: next } : current));
    },
    [account],
  );

  const cancelVerification = useCallback(async () => {
    setVerification(null);
    await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
  }, []);

  const signOut = useCallback(async () => {
    try {
      // Stop push alerts to this device while the session can still authenticate.
      await unregisterPushNotifications();
      await logoutApi();
    } finally {
      setAccount(null);
      setVerification(null);
      await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
    }
  }, []);

  const deleteAccount = useCallback(async () => {
    if (!account) return;
    try {
      await deleteCurrentAccount();
    } finally {
      const phone = account.phone;
      setAccount(null);
      setVerification(null);
      await AsyncStorage.multiRemove([PENDING_KEY, jobsKey(phone), workKey(phone)]).catch(() => undefined);
    }
  }, [account]);

  const value = useMemo<AuthContextValue>(
    () => ({
      account,
      verification,
      isHydrated,
      apiRequest: authenticatedRequest,
      register,
      login,
      loginWithOtp,
      updateRole,
      resendCode,
      verifyCode,
      cancelVerification,
      adoptVerifiedPhone,
      resetPin,
      signOut,
      deleteAccount,
      switchRole,
    }),
    [
      account,
      adoptVerifiedPhone,
      cancelVerification,
      deleteAccount,
      isHydrated,
      login,
      loginWithOtp,
      register,
      resendCode,
      resetPin,
      signOut,
      updateRole,
      verification,
      verifyCode,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
