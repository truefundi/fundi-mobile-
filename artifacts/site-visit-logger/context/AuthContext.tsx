import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
import { FundiApiError, fundiApi } from "@/services/fundi-api";
import { signInWithGoogle, signOutGoogle } from "@/services/google-auth";

/** A customer account returned by fundi-api. */
export type Account = {
  id: string;
  phone: string;
  name: string;
  email?: string | null;
  location: string;
  createdAt: string;
};

/** The OTP is generated and verified by fundi-api, never on this device. */
export type Verification = {
  phone: string;
  intent: "register" | "login";
  name: string;
  sentAt: string;
};

type ApiUser = {
  id: string;
  fullName: string;
  phoneNumber: string;
  email?: string | null;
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
  register: (name: string, phone: string) => Promise<void>;
  login: (phone: string) => Promise<void>;
  googleRegister: (name: string, phone: string) => Promise<void>;
  googleLogin: () => Promise<void>;
  resendCode: () => Promise<void>;
  verifyCode: (entered: string) => Promise<void>;
  cancelVerification: () => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<"complete" | "pending">;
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
    location: DEFAULT_LOCATION,
    createdAt: new Date().toISOString(),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [tokens, setTokens] = useState<StoredTokens | null>(null);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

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
          setTokens(storedTokens);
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
  }, []);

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
    setTokens(nextTokens);
    setVerification(null);
  }, []);

  const clearLocalSession = useCallback(async () => {
    await Promise.all([
      SecureStore.deleteItemAsync(API_TOKENS_KEY),
      AsyncStorage.multiRemove([SESSION_KEY, PENDING_KEY]),
    ]);
    setAccount(null);
    setTokens(null);
    setVerification(null);
  }, []);

  const authenticatedRequest = useCallback(
    async <T,>(
      path: string,
      options: { method?: "GET" | "POST" | "DELETE"; body?: unknown } = {},
    ): Promise<T> => {
      if (!tokens) throw new Error("Sign in to continue.");
      try {
        return await fundiApi<T>(path, {
          ...options,
          accessToken: tokens.accessToken,
        });
      } catch (error) {
        if (!(error instanceof FundiApiError) || error.status !== 401) {
          throw error;
        }
        const refreshed = await fundiApi<TokenPair>("/api/v1/auth/refresh", {
          body: { refreshToken: tokens.refreshToken },
        });
        const refreshedTokens = {
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken,
        };
        await SecureStore.setItemAsync(
          API_TOKENS_KEY,
          JSON.stringify(refreshedTokens),
        );
        setTokens(refreshedTokens);
        return fundiApi<T>(path, {
          ...options,
          accessToken: refreshed.accessToken,
        });
      }
    },
    [tokens],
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
      await fundiApi("/api/v1/auth/login", { body: { phoneNumber: phone } });
      await rememberVerification({
        phone,
        intent: "register",
        name,
        sentAt: new Date().toISOString(),
      });
    },
    [rememberVerification],
  );

  const login = useCallback(
    async (phoneInput: string) => {
      const phone = normalisePhone(phoneInput);
      if (!phone) throw new Error(PHONE_RULE);
      await fundiApi<{ message: string }>("/api/v1/auth/login", {
        body: { phoneNumber: phone },
      });
      await rememberVerification({
        phone,
        intent: "login",
        name: formatPhone(phone),
        sentAt: new Date().toISOString(),
      });
    },
    [rememberVerification],
  );

  const googleRegister = useCallback(
    async (nameInput: string, phoneInput: string) => {
      const phone = normalisePhone(phoneInput);
      if (!phone) throw new Error(PHONE_RULE);

      const googleAccount = await signInWithGoogle();
      try {
        const name = nameInput.trim()
          ? normaliseName(nameInput)
          : normaliseName(googleAccount.displayName ?? "");
        if (!name) {
          throw new Error(
            "Enter your first and last name, or add them to your Google profile.",
          );
        }
        const result = await fundiApi<TokenPair>(
          "/api/v1/auth/google/register",
          {
            body: {
              idToken: googleAccount.idToken,
              fullName: name,
              phoneNumber: phone,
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

  const resendCode = useCallback(async () => {
    if (!verification)
      throw new Error("Enter your phone number to get a code.");
    const waited = Date.now() - new Date(verification.sentAt).getTime();
    if (waited < RESEND_AFTER_MS) {
      const seconds = Math.ceil((RESEND_AFTER_MS - waited) / 1000);
      throw new Error(`You can ask for a new code in ${seconds}s.`);
    }

    await fundiApi("/api/v1/auth/resend-otp", {
      body: { phoneNumber: verification.phone },
    });
    await rememberVerification({
      ...verification,
      sentAt: new Date().toISOString(),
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
    await AsyncStorage.multiRemove([
      jobsKey(account.phone),
      workKey(account.phone),
    ]);
    await signOutGoogle();
    return result.firebaseDeletion;
  }, [account, authenticatedRequest, clearLocalSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      account,
      verification,
      isHydrated,
      register,
      login,
      googleRegister,
      googleLogin,
      resendCode,
      verifyCode,
      cancelVerification,
      signOut,
      deleteAccount,
    }),
    [
      account,
      cancelVerification,
      deleteAccount,
      googleLogin,
      googleRegister,
      isHydrated,
      login,
      register,
      resendCode,
      signOut,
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
