import AsyncStorage from '@react-native-async-storage/async-storage';
import { unregisterPushNotifications } from '@/lib/push-notifications';
import React, { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { formatPhone, normaliseName, normalisePhone, PHONE_RULE } from '@/constants/auth';
import { DEFAULT_LOCATION } from '@/constants/profile';
import { jobsKey, PENDING_KEY, phoneScopedKeys, workKey } from '@/constants/storage';
import { ApiRequestError } from '@/lib/api';
import { clearTokens, getAccessToken, getRefreshToken, storeTokens } from '@/lib/auth-session';
import { FundiApiError, fundiApi, type RequestOptions } from '@/services/fundi-api';
import { signInWithGoogle, signOutGoogle, type GoogleSignInResult } from '@/services/google-auth';
import { signInWithApple } from '@/services/apple-auth';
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
  type AuthTokensResponse,
  type ApiUser,
} from '@/lib/auth-api';

/** A registered customer or technician. */
export type Account = {
  id: string;
  phone: string;
  name: string;
  email?: string | null;
  avatarUrl?: string | null;
  role?: "CUSTOMER" | "TECHNICIAN";
  location: string;
  createdAt: string;
};

export type Verification = {
  phone: string;
  intent: 'register' | 'login';
  sentAt: string;
  developmentOtp?: string;
};

export type GoogleRegistrationDraft = GoogleSignInResult;

type TokenPair = AuthTokensResponse;

type StoredTokens = Pick<TokenPair, "accessToken" | "refreshToken">;
type AuthRequestOptions = Omit<RequestOptions, "accessToken">;

type AuthContextValue = {
  account: Account | null;
  /** Verification state for 6-digit OTP confirmation. */
  verification: Verification | null;
  /** False until stored session has been checked. */
  isHydrated: boolean;
  apiRequest: <T>(path: string, options?: AuthRequestOptions) => Promise<T>;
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
  startGoogleRegistration: () => Promise<GoogleRegistrationDraft | null>;
  completeGoogleRegistration: (
    draft: GoogleRegistrationDraft,
    name: string,
    phone?: string,
  ) => Promise<void>;
  googleLogin: () => Promise<void>;
  appleLogin: () => Promise<void>;
  appleRegister: (fallbackName?: string) => Promise<void>;
  linkGoogleAccount: () => Promise<void>;
  updateAccount: (input: {
    fullName: string;
    phoneNumber?: string;
    email: string | null;
  }) => Promise<void>;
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
    phone: user.phoneNumber ?? '',
    name: user.fullName,
    email: user.email ?? null,
    avatarUrl: user.avatarUrl ?? null,
    location: DEFAULT_LOCATION,
    createdAt: user.createdAt ?? new Date().toISOString(),
    role: user.role === 'ADMIN' ? undefined : user.role,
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
  const [tokens, setTokens] = useState<StoredTokens | null>(null);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const tokensRef = useRef<StoredTokens | null>(null);
  const refreshPromiseRef = useRef<Promise<StoredTokens> | null>(null);

  const updateTokens = useCallback((nextTokens: StoredTokens | null) => {
    tokensRef.current = nextTokens;
    setTokens(nextTokens);
  }, []);

  const persistSession = useCallback(async (result: TokenPair) => {
    const nextAccount = accountFromApi(result.user);
    const nextTokens = {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    };
    await storeTokens(nextTokens.accessToken, nextTokens.refreshToken);
    await setCachedUser(result.user);
    await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
    updateTokens(nextTokens);
    setAccount(nextAccount);
    setVerification(null);
  }, [updateTokens]);

  const clearLocalSession = useCallback(async () => {
    await clearTokens();
    await setCachedUser(null);
    await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
    updateTokens(null);
    setAccount(null);
    setVerification(null);
  }, [updateTokens]);

  const authenticatedRequest = useCallback(
    async <T,>(path: string, options: AuthRequestOptions = {}): Promise<T> => {
      const requestTokens = tokensRef.current;
      if (!requestTokens) throw new Error('Sign in to continue.');
      try {
        return await fundiApi<T>(path, { ...options, accessToken: requestTokens.accessToken });
      } catch (error) {
        if (!(error instanceof FundiApiError) || error.status !== 401) throw error;

        let currentTokens = tokensRef.current;
        if (!currentTokens) throw new Error('Your session has ended. Please sign in again.');
        if (currentTokens.accessToken === requestTokens.accessToken) {
          if (!refreshPromiseRef.current) {
            const refreshRequest = (async () => {
              try {
                const refreshed = await refreshTokens();
                const refreshedTokens = {
                  accessToken: refreshed.accessToken,
                  refreshToken: refreshed.refreshToken,
                };
                updateTokens(refreshedTokens);
                return refreshedTokens;
              } catch (refreshError) {
                if (refreshError instanceof ApiRequestError && refreshError.status === 401) {
                  await clearLocalSession();
                  throw new Error('Your session has ended. Please sign in again.');
                }
                throw refreshError;
              } finally {
                refreshPromiseRef.current = null;
              }
            })();
            refreshPromiseRef.current = refreshRequest;
          }
          currentTokens = await refreshPromiseRef.current;
        }
        return fundiApi<T>(path, { ...options, accessToken: currentTokens.accessToken });
      }
    },
    [clearLocalSession, updateTokens],
  );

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
        const [accessToken, refreshToken] = user
          ? await Promise.all([getAccessToken(), getRefreshToken()])
          : [null, null];
        if (mounted) {
          setAccount(user ? accountFromApi(user) : null);
          updateTokens(
            accessToken && refreshToken ? { accessToken, refreshToken } : null,
          );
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
        await persistSession(session);
        return;
      }

      const email = emailOrPin && emailOrPin.includes('@') ? emailOrPin : undefined;

      const res = await registerApi(name, cleanPhone, email, role);
      const pending: Verification = {
        phone: res.phoneNumber,
        intent: 'register',
        sentAt: new Date().toISOString(),
        developmentOtp: res.developmentOtp,
      };
      setVerification(pending);
      await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending)).catch(() => undefined);
    },
    [persistSession],
  );

  const login = useCallback(async (phoneInput: string, optionalPin?: string) => {
    const cleanPhone = phoneInput.trim();
    if (!cleanPhone || cleanPhone.length < 7) throw new Error(PHONE_RULE);

    if (optionalPin && /^\d{4,6}$/.test(optionalPin.trim())) {
      const session = await loginWithPin(cleanPhone, optionalPin.trim());
      await persistSession(session);
      return;
    }

    const response = await requestLoginOtp(cleanPhone);
    const normalized = cleanAndNormalizePhone(cleanPhone);
    const pending: Verification = {
      phone: normalized,
      intent: 'login',
      sentAt: new Date().toISOString(),
      developmentOtp: response.developmentOtp,
    };
    setVerification(pending);
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending)).catch(() => undefined);
  }, [persistSession]);

  const loginWithOtp = useCallback(async (phoneInput: string) => {
    const cleanPhone = phoneInput.trim();
    if (!cleanPhone || cleanPhone.length < 7) throw new Error(PHONE_RULE);

    const response = await requestLoginOtp(cleanPhone);
    const normalized = cleanAndNormalizePhone(cleanPhone);
    const pending: Verification = {
      phone: normalized,
      intent: 'login',
      sentAt: new Date().toISOString(),
      developmentOtp: response.developmentOtp,
    };
    setVerification(pending);
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending)).catch(() => undefined);
  }, []);

  const updateRole = useCallback(
    async (newRole: 'CUSTOMER' | 'TECHNICIAN') => {
      if (!account) return;
      await switchUserRole(newRole);
      setAccount((prev) => (prev ? { ...prev, role: newRole } : null));
      const cached = await getCachedUser();
      if (cached) await setCachedUser({ ...cached, role: newRole });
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

  const appleLogin = useCallback(async () => {
    const { idToken } = await signInWithApple();
    const result = await fundiApi<TokenPair>('/api/v1/auth/apple/login', {
      body: { idToken },
    });
    await persistSession(result);
  }, [persistSession]);

  const appleRegister = useCallback(
    async (fallbackName?: string) => {
      const { idToken, displayName } = await signInWithApple();
      const fullName =
        normaliseName(displayName || fallbackName || '') || 'TapFundi User';
      const result = await fundiApi<TokenPair>('/api/v1/auth/apple/register', {
        body: { idToken, fullName },
      });
      await persistSession(result);
    },
    [persistSession],
  );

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

  const updateAccount = useCallback(
    async (input: { fullName: string; phoneNumber?: string; email: string | null }) => {
      if (!account) throw new Error('Sign in before updating your profile.');
      const updated = await authenticatedRequest<ApiUser>('/api/v1/users/me', {
        method: 'PATCH',
        body: input,
      });
      const nextPhone = updated.phoneNumber || account.phone;
      if (nextPhone !== account.phone) {
        await moveAccountStorage(account.phone || account.id, nextPhone);
      }
      const nextAccount: Account = {
        ...account,
        name: updated.fullName || input.fullName,
        phone: nextPhone,
        email: updated.email ?? input.email,
        role: updated.role === 'ADMIN' ? undefined : updated.role ?? account.role,
      };
      setAccount(nextAccount);
      await setCachedUser({
        ...updated,
        fullName: nextAccount.name,
        phoneNumber: nextPhone,
        email: nextAccount.email,
      });
    },
    [account, authenticatedRequest],
  );

  const resendCode = useCallback(async () => {
    if (!verification) throw new Error('No pending verification found.');
    const response = await resendOtp(verification.phone);
    const updated: Verification = {
      ...verification,
      sentAt: new Date().toISOString(),
      developmentOtp: response.developmentOtp,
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
      await persistSession(session);
    },
    [persistSession, verification],
  );

  const resetPin = useCallback(async (phone: string, code: string, newPin: string) => {
    const session = await resetPinApi(phone, code, newPin);
    await persistSession(session);
  }, [persistSession]);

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
      await signOutGoogle();
    } finally {
      updateTokens(null);
      setAccount(null);
      setVerification(null);
      await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
    }
  }, [updateTokens]);

  const deleteAccount = useCallback(async () => {
    if (!account) return;
    try {
      await deleteCurrentAccount();
    } finally {
      const phone = account.phone;
      setAccount(null);
      updateTokens(null);
      setVerification(null);
      await AsyncStorage.multiRemove([PENDING_KEY, jobsKey(phone), workKey(phone)]).catch(() => undefined);
      await signOutGoogle();
    }
  }, [account, updateTokens]);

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
      startGoogleRegistration,
      completeGoogleRegistration,
      googleLogin,
      appleLogin,
      appleRegister,
      linkGoogleAccount,
      updateAccount,
      resendCode,
      verifyCode,
      cancelVerification,
      adoptVerifiedPhone,
      resetPin,
      signOut,
      deleteAccount,
    }),
    [
      account,
      adoptVerifiedPhone,
      authenticatedRequest,
      cancelVerification,
      completeGoogleRegistration,
      deleteAccount,
      googleLogin,
      isHydrated,
      linkGoogleAccount,
      login,
      loginWithOtp,
      register,
      resendCode,
      resetPin,
      signOut,
      startGoogleRegistration,
      updateRole,
      updateAccount,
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
