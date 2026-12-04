import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as SecureStore from "expo-secure-store";
import {
  formatPhone,
  normaliseName,
  normalisePhone,
  PHONE_RULE,
  RESEND_AFTER_MS,
} from "@/constants/auth";
import { DEFAULT_LOCATION } from "@/constants/profile";
import {
  API_TOKENS_KEY,
  jobsKey,
  PENDING_KEY,
  SESSION_KEY,
  workKey,
} from "@/constants/storage";
import {
  FundiApiError,
  fundiApi,
  type RequestOptions,
} from "@/services/fundi-api";
import {
  signInWithGoogle,
  signOutGoogle,
  type GoogleSignInResult,
} from "@/services/google-auth";

/** A customer account returned by fundi-api. */
export type Account = {
  id: string;
  phone: string | null;
  name: string;
  email?: string | null;
  role?: "CUSTOMER" | "TECHNICIAN";
  location: string;
  createdAt: string;
};

/** The OTP is generated and verified by fundi-api, never on this device. */
export type Verification = {
  phone: string;
  intent: "register" | "login";
  name: string;
  sentAt: string;
  developmentOtp?: string;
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
  verification: Verification | null;
  isHydrated: boolean;
  apiRequest: <T>(path: string, options?: Omit<RequestOptions, "accessToken">) => Promise<T>;
  register: (name: string, phone: string) => Promise<void>;
  login: (phone: string) => Promise<void>;
  startGoogleRegistration: () => Promise<GoogleRegistrationDraft | null>;
  completeGoogleRegistration: (
    draft: GoogleRegistrationDraft,
    name: string,
    phone?: string,
  ) => Promise<void>;
  googleLogin: () => Promise<void>;
  linkGoogleAccount: () => Promise<void>;
  updateAccount: (input: {
    fullName: string;
    phoneNumber?: string;
    email: string | null;
  }) => Promise<void>;
  updateVerifiedPhone: (phoneNumber: string) => Promise<void>;
  resendCode: () => Promise<void>;
  verifyCode: (entered: string) => Promise<void>;
  cancelVerification: () => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<"complete" | "pending">;
  switchRole: (role: "CUSTOMER" | "TECHNICIAN") => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function parse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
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
  const [tokens, setTokens] = useState<StoredTokens | null>(null);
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
        const [sessionRaw, tokensRaw, pendingRaw] = await Promise.all([
          AsyncStorage.getItem(SESSION_KEY),
          SecureStore.getItemAsync(API_TOKENS_KEY),
          AsyncStorage.getItem(PENDING_KEY),
        ]);
        if (!mounted) return;

        const storedSession = parse<StoredSession>(sessionRaw);
        const storedTokens = parse<StoredTokens>(tokensRaw);
        if (
          storedSession?.account &&
          storedTokens?.accessToken &&
          storedTokens.refreshToken
        ) {
          setAccount(storedSession.account);
          updateTokens(storedTokens);
        } else {
          await Promise.all([
            AsyncStorage.removeItem(SESSION_KEY),
            SecureStore.deleteItemAsync(API_TOKENS_KEY),
          ]);
        }
        setVerification(parse<Verification>(pendingRaw));
      } catch (error) {
        console.error("Could not restore the saved Fundi session.", error);
      } finally {
        if (mounted) setIsHydrated(true);
      }
    };
    void hydrate();
    return () => {
      mounted = false;
    };
  }, [updateTokens]);

  const rememberVerification = useCallback(
    async (next: Verification | null) => {
      if (next) await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(next));
      else await AsyncStorage.removeItem(PENDING_KEY);
      setVerification(next);
    },
    [],
  );

  const persistSession = useCallback(async (result: TokenPair) => {
    const nextAccount = toAccount(result.user);
    const nextTokens = {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    };
    try {
      await SecureStore.setItemAsync(
        API_TOKENS_KEY,
        JSON.stringify(nextTokens),
      );
      await AsyncStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ account: nextAccount } satisfies StoredSession),
      );
      await AsyncStorage.removeItem(PENDING_KEY);
    } catch (error) {
      const cleanup = await Promise.allSettled([
        SecureStore.deleteItemAsync(API_TOKENS_KEY),
        AsyncStorage.multiRemove([SESSION_KEY, PENDING_KEY]),
      ]);
      for (const result of cleanup) {
        if (result.status === "rejected") {
          console.error(
            "Could not roll back a partially saved session.",
            result.reason,
          );
        }
      }
      throw new Error("Could not securely save your Fundi sign-in. Try again.");
    }
    setAccount(nextAccount);
    updateTokens(nextTokens);
    setVerification(null);
  }, [updateTokens]);

  const clearLocalSession = useCallback(async () => {
    await Promise.all([
      SecureStore.deleteItemAsync(API_TOKENS_KEY),
      AsyncStorage.multiRemove([SESSION_KEY, PENDING_KEY]),
    ]);
    setAccount(null);
    updateTokens(null);
    setVerification(null);
  }, [updateTokens]);

  const authenticatedRequest = useCallback(
    async <T,>(
      path: string,
      options: Omit<RequestOptions, "accessToken"> = {},
    ): Promise<T> => {
      const requestTokens = tokensRef.current;
      if (!requestTokens) throw new Error("Sign in to continue.");
      try {
        return await fundiApi<T>(path, {
          ...options,
          accessToken: requestTokens.accessToken,
        });
      } catch (error) {
        if (!(error instanceof FundiApiError) || error.status !== 401) {
          throw error;
        }
        let currentTokens = tokensRef.current;
        if (!currentTokens) throw new Error("Your session has ended. Please sign in again.");
        if (currentTokens.accessToken === requestTokens.accessToken) {
          if (!refreshPromiseRef.current) {
            const refreshRequest = (async () => {
              try {
                const refreshed = await fundiApi<TokenPair>("/api/v1/auth/refresh", {
                  body: { refreshToken: requestTokens.refreshToken },
                });
                const refreshedTokens = {
                  accessToken: refreshed.accessToken,
                  refreshToken: refreshed.refreshToken,
                };
                await SecureStore.setItemAsync(
                  API_TOKENS_KEY,
                  JSON.stringify(refreshedTokens),
                );
                updateTokens(refreshedTokens);
                return refreshedTokens;
              } catch (refreshError) {
                if (refreshError instanceof FundiApiError && refreshError.status === 401) {
                  await clearLocalSession();
                  throw new Error("Your session has ended. Please sign in again.");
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
        return fundiApi<T>(path, {
          ...options,
          accessToken: currentTokens.accessToken,
        });
      }
    },
    [clearLocalSession, updateTokens],
  );

  const register = useCallback(
    async (nameInput: string, phoneInput: string) => {
      const name = normaliseName(nameInput);
      if (!name) throw new Error("Enter your full name, first and last.");
      const phone = normalisePhone(phoneInput);
      if (!phone) throw new Error(PHONE_RULE);

      await fundiApi("/api/v1/auth/register", {
        body: { fullName: name, phoneNumber: phone, role: "CUSTOMER" },
      });
      const otpResponse = await fundiApi<{ developmentOtp?: string }>(
        "/api/v1/auth/login",
        { body: { phoneNumber: phone } },
      );
      await rememberVerification({
        phone,
        intent: "register",
        name,
        sentAt: new Date().toISOString(),
        developmentOtp: otpResponse.developmentOtp,
      });
    },
    [rememberVerification],
  );

  const login = useCallback(
    async (phoneInput: string) => {
      const phone = normalisePhone(phoneInput);
      if (!phone) throw new Error(PHONE_RULE);
      const otpResponse = await fundiApi<{ developmentOtp?: string }>(
        "/api/v1/auth/login",
        { body: { phoneNumber: phone } },
      );
      await rememberVerification({
        phone,
        intent: "login",
        name: formatPhone(phone),
        sentAt: new Date().toISOString(),
        developmentOtp: otpResponse.developmentOtp,
      });
    },
    [rememberVerification],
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
    if (!verification)
      throw new Error("Enter your phone number to get a code.");
    const waited = Date.now() - new Date(verification.sentAt).getTime();
    if (waited < RESEND_AFTER_MS) {
      const seconds = Math.ceil((RESEND_AFTER_MS - waited) / 1000);
      throw new Error(`You can ask for a new code in ${seconds}s.`);
    }

    const otpResponse = await fundiApi<{ developmentOtp?: string }>(
      "/api/v1/auth/resend-otp",
      { body: { phoneNumber: verification.phone } },
    );
    await rememberVerification({
      ...verification,
      sentAt: new Date().toISOString(),
      developmentOtp: otpResponse.developmentOtp,
    });
  }, [rememberVerification, verification]);

  const verifyCode = useCallback(
    async (entered: string) => {
      if (!verification)
        throw new Error("Enter your phone number to get a code.");
      const otp = entered.replace(/\D/gu, "");
      if (!/^\d{6}$/u.test(otp))
        throw new Error("Enter the 6-digit code we sent you.");

      const result = await fundiApi<TokenPair>("/api/v1/auth/verify-otp", {
        body: { phoneNumber: verification.phone, otp },
      });
      await persistSession(result);
    },
    [persistSession, verification],
  );

  const cancelVerification = useCallback(async () => {
    await rememberVerification(null);
  }, [rememberVerification]);

  const signOut = useCallback(async () => {
    if (tokens) {
      await authenticatedRequest("/api/v1/auth/logout", {
        body: { refreshToken: tokens.refreshToken },
      });
    }
    await clearLocalSession();
    await signOutGoogle();
  }, [authenticatedRequest, clearLocalSession, tokens]);

  const deleteAccount = useCallback(async () => {
    if (!account) throw new Error("There is no signed-in Fundi account.");
    const result = await authenticatedRequest<{
      firebaseDeletion: "complete" | "pending";
    }>("/api/v1/users/me", { method: "DELETE" });
    await clearLocalSession();
    const accountKey = account.phone ?? account.id;
    await AsyncStorage.multiRemove([
      jobsKey(accountKey),
      workKey(accountKey),
    ]);
    await signOutGoogle();
    return result.firebaseDeletion;
  }, [account, authenticatedRequest, clearLocalSession]);

  const updateAccount = useCallback(
    async (input: {
      fullName: string;
      phoneNumber?: string;
      email: string | null;
    }) => {
      if (!account) throw new Error("Sign in before updating your profile.");
      const updated = await authenticatedRequest<ApiUser>(
        "/api/v1/users/me",
        { method: "PATCH", body: input },
      );
      const nextPhone = updated.phoneNumber ?? account.phone;
      if (nextPhone) {
        await moveAccountStorage(
          account.phone ?? account.id,
          nextPhone,
        );
      }
      const nextAccount: Account = {
        ...account,
        name: updated.fullName,
        phone: nextPhone,
        email: updated.email ?? null,
        role: updated.role ?? account.role,
      };
      setAccount(nextAccount);
      try {
        await AsyncStorage.setItem(
          SESSION_KEY,
          JSON.stringify({ account: nextAccount } satisfies StoredSession),
        );
      } catch (error) {
        console.error("Could not save the updated profile on this device.", error);
        throw new Error("Your profile was updated, but could not be saved on this device.");
      }
    },
    [account, authenticatedRequest],
  );

  const updateVerifiedPhone = useCallback(
    async (phoneNumber: string) => {
      if (!account) throw new Error("Sign in before verifying your phone.");
      await moveAccountStorage(account.phone ?? account.id, phoneNumber);
      const nextAccount = { ...account, phone: phoneNumber };
      setAccount(nextAccount);
      try {
        await AsyncStorage.setItem(
          SESSION_KEY,
          JSON.stringify({ account: nextAccount } satisfies StoredSession),
        );
      } catch (error) {
        console.error("Could not save your verified phone on this device.", error);
        throw new Error("Your phone was verified, but could not be saved on this device.");
      }
    },
    [account],
  );

  const switchRole = useCallback(
    async (role: "CUSTOMER" | "TECHNICIAN") => {
      if (!account) throw new Error("Sign in before changing account mode.");
      const result = await authenticatedRequest<{ role: "CUSTOMER" | "TECHNICIAN" }>(
        "/api/v1/users/me/role",
        { method: "PATCH", body: { role } },
      );
      const updatedAccount = { ...account, role: result.role };
      setAccount(updatedAccount);
      await AsyncStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ account: updatedAccount } satisfies StoredSession),
      );
    },
    [account, authenticatedRequest],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      account,
      verification,
      isHydrated,
      apiRequest: authenticatedRequest,
      register,
      login,
      startGoogleRegistration,
      completeGoogleRegistration,
      googleLogin,
      linkGoogleAccount,
      updateAccount,
      updateVerifiedPhone,
      resendCode,
      verifyCode,
      cancelVerification,
      signOut,
      deleteAccount,
      switchRole,
    }),
    [
      account,
      authenticatedRequest,
      cancelVerification,
      deleteAccount,
      googleLogin,
      startGoogleRegistration,
      completeGoogleRegistration,
      isHydrated,
      login,
      linkGoogleAccount,
      register,
      resendCode,
      signOut,
      switchRole,
      updateAccount,
      updateVerifiedPhone,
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
