import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest, ApiRequestError, setSessionRenewal } from '@/lib/api';
import { reconnectEventsSocket } from '@/lib/events-socket';
import { tr } from '@/i18n';
import { clearTokens, getAccessToken, getRefreshToken, storeTokens } from '@/lib/auth-session';

export type ApiUser = {
  id: string;
  fullName: string;
  phoneNumber: string | null;
  role: 'CUSTOMER' | 'TECHNICIAN' | 'ADMIN';
  email?: string | null;
  avatarUrl?: string | null;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type AuthTokensResponse = {
  user: ApiUser;
  accessToken: string;
  refreshToken: string;
};

export type OtpRequestResponse = {
  message: string;
  developmentOtp?: string;
};

const CACHED_USER_KEY = 'fundi.auth.cached-user';

function isWeb(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

/** Retrieve cached user stored on this device. */
export async function getCachedUser(): Promise<ApiUser | null> {
  try {
    const raw = isWeb()
      ? window.localStorage.getItem(CACHED_USER_KEY)
      : await AsyncStorage.getItem(CACHED_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Cache the user profile on disk. */
export async function setCachedUser(user: ApiUser | null): Promise<void> {
  try {
    if (user) {
      const serialized = JSON.stringify(user);
      if (isWeb()) {
        window.localStorage.setItem(CACHED_USER_KEY, serialized);
      }
      await AsyncStorage.setItem(CACHED_USER_KEY, serialized);
    } else {
      if (isWeb()) {
        window.localStorage.removeItem(CACHED_USER_KEY);
      }
      await AsyncStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {}
}

/** Normalizes phone numbers to standard Rwandan (+25078/79/72/73) or international E.164. */
export function cleanAndNormalizePhone(phone: string | null | undefined): string {
  const cleaned = (phone ?? '').replace(/[\s()-]/g, '');
  // Rwandan local format e.g. 0788123456 -> +250788123456
  if (/^0(78|79|72|73)\d{7}$/.test(cleaned)) {
    return `+250${cleaned.slice(1)}`;
  }
  // Missing dial code e.g. 788123456 -> +250788123456
  if (/^(78|79|72|73)\d{7}$/.test(cleaned)) {
    return `+250${cleaned}`;
  }
  return cleaned;
}

/**
 * Registers a new account with Full Name, Phone Number, and optional role/email.
 * Calls backend POST /api/v1/auth/register.
 * Dispatches initial OTP for customer accounts so verification can proceed immediately.
 */
export async function register(
  fullName: string,
  phoneNumber: string,
  email?: string,
  role: 'CUSTOMER' | 'TECHNICIAN' = 'CUSTOMER',
): Promise<{ message: string; user: ApiUser; phoneNumber: string; developmentOtp?: string }> {
  const normalizedPhone = cleanAndNormalizePhone(phoneNumber);
  const trimmedName = fullName.trim();
  const trimmedEmail = email?.trim().toLowerCase() || undefined;

  const payload: {
    fullName: string;
    phoneNumber: string;
    email?: string;
    role?: 'CUSTOMER' | 'TECHNICIAN';
  } = {
    fullName: trimmedName,
    phoneNumber: normalizedPhone,
    role,
  };
  if (trimmedEmail) {
    payload.email = trimmedEmail;
  }

  // 1. Register with backend
  const response = await apiRequest<{ message: string; user: ApiUser; developmentOtp?: string }>('/api/v1/auth/register', {
    method: 'POST',
    body: payload,
  });

  let developmentOtp = response.developmentOtp;
  // 2. Customer registration in NestJS does not dispatch an OTP automatically.
  // Dispatch a login OTP for customers so they transition directly to OTP entry.
  // Technician accounts in NestJS already receive an OTP during register.
  if (role !== 'TECHNICIAN') {
    const otpResponse = await requestLoginOtp(normalizedPhone);
    developmentOtp = otpResponse.developmentOtp;
  }

  return {
    message: response.message,
    user: response.user,
    phoneNumber: normalizedPhone,
    developmentOtp,
  };
}

/**
 * Whether a phone number is still free to register, so sign-up can stop at the
 * number instead of after the PIN. Calls POST /api/v1/auth/phone/availability.
 */
export async function checkPhoneAvailability(phoneNumber: string): Promise<boolean> {
  const result = await apiRequest<{ phoneNumber: string; available: boolean }>('/api/v1/auth/phone/availability', {
    method: 'POST',
    body: { phoneNumber: cleanAndNormalizePhone(phoneNumber) },
  });
  return result.available;
}

/**
 * Requests a login OTP for an existing account.
 * Calls backend POST /api/v1/auth/login.
 */
export async function requestLoginOtp(phoneNumber: string): Promise<OtpRequestResponse> {
  const normalizedPhone = cleanAndNormalizePhone(phoneNumber);
  return apiRequest<{ message: string }>('/api/v1/auth/login', {
    method: 'POST',
    body: { phoneNumber: normalizedPhone },
  });
}

/**
 * Verifies a 6-digit OTP and retrieves access and refresh JWT tokens.
 * Calls backend POST /api/v1/auth/verify-otp.
 */
export async function verifyOtp(phoneNumber: string, otp: string): Promise<AuthTokensResponse> {
  const normalizedPhone = cleanAndNormalizePhone(phoneNumber);
  const cleanOtp = otp.trim();

  const response = await apiRequest<AuthTokensResponse>('/api/v1/auth/verify-otp', {
    method: 'POST',
    body: {
      phoneNumber: normalizedPhone,
      otp: cleanOtp,
    },
  });

  if (response.accessToken && response.refreshToken) {
    await storeTokens(response.accessToken, response.refreshToken);
    await setCachedUser(response.user);
  }

  return response;
}

/**
 * Resends a pending OTP.
 * Calls backend POST /api/v1/auth/resend-otp.
 */
export async function resendOtp(phoneNumber: string): Promise<OtpRequestResponse> {
  const normalizedPhone = cleanAndNormalizePhone(phoneNumber);
  return apiRequest<{ message: string }>('/api/v1/auth/resend-otp', {
    method: 'POST',
    body: { phoneNumber: normalizedPhone },
  });
}

/**
 * Exchanges a valid refresh token for a new access and refresh token pair.
 * Calls backend POST /api/v1/auth/refresh.
 */
export function refreshTokens(): Promise<AuthTokensResponse> {
  // One at a time: a refresh token works once, so two callers must share the answer.
  refreshing ??= exchangeRefreshToken().finally(() => {
    refreshing = null;
  });
  return refreshing;
}
let refreshing: Promise<AuthTokensResponse> | null = null;

setSessionRenewal(async (usedToken) => {
  // Already renewed by another request while this one was on its way.
  const current = await getAccessToken();
  if (current !== usedToken) return Boolean(current);
  return refreshTokens().then(
    () => true,
    () => false,
  );
});

async function exchangeRefreshToken(): Promise<AuthTokensResponse> {
  const refreshToken = await getRefreshToken();
  if (!refreshToken) {
    throw new Error(tr().common.noRefreshToken);
  }

  const response = await apiRequest<AuthTokensResponse>('/api/v1/auth/refresh', {
    method: 'POST',
    body: { refreshToken },
  });

  if (response.accessToken && response.refreshToken) {
    await storeTokens(response.accessToken, response.refreshToken);
    await setCachedUser(response.user);
    reconnectEventsSocket();
  }

  return response;
}

/**
 * Restores the active user session on app launch.
 * Calls GET /api/v1/auth/me; falls back to POST /api/v1/auth/refresh if 401.
 */
export async function restoreSession(): Promise<ApiUser | null> {
  const refreshToken = await getRefreshToken();
  if (!refreshToken) {
    await clearTokens();
    await setCachedUser(null);
    return null;
  }

  try {
    const user = await apiRequest<ApiUser>('/api/v1/auth/me', {
      authenticated: true,
    });
    await setCachedUser(user);
    return user;
  } catch (error) {
    // If access token expired (401), attempt to rotate via refresh token
    if (error instanceof ApiRequestError && error.status === 401) {
      try {
        const refreshed = await refreshTokens();
        return refreshed.user;
      } catch (refreshError) {
        // Only the API's own refusal ends the session: 401 for a refresh token that is
        // invalid, expired or revoked, 403 for an account that is no longer active.
        // A dropped connection or a server problem keeps it, to be tried again.
        if (refreshError instanceof ApiRequestError && (refreshError.status === 401 || refreshError.status === 403)) {
          await clearTokens();
          await setCachedUser(null);
          return null;
        }
      }
    }

    // The device is offline or the API has a problem: carry on as the last known user
    const cached = await getCachedUser();
    if (cached) return cached;

    return null;
  }
}

/**
 * Revokes the server session and clears local credentials.
 * Calls backend POST /api/v1/auth/logout.
 */
export async function logout(): Promise<void> {
  try {
    const refreshToken = await getRefreshToken();
    if (refreshToken) {
      await apiRequest<{ message: string }>('/api/v1/auth/logout', {
        method: 'POST',
        authenticated: true,
        body: { refreshToken },
      }).catch(() => undefined);
    }
  } finally {
    await clearTokens();
    await setCachedUser(null);
  }
}

/**
 * Permanently deletes the account on the backend and clears local storage.
 * Calls backend DELETE /api/v1/users/me.
 */
export async function deleteCurrentAccount(): Promise<void> {
  try {
    await apiRequest<{ message: string }>('/api/v1/users/me', {
      method: 'DELETE',
      authenticated: true,
    });
  } finally {
    await clearTokens();
    await setCachedUser(null);
  }
}

/**
 * Switches the signed-in account between hiring (CUSTOMER) and working (TECHNICIAN).
 * Calls backend PATCH /api/v1/users/me/role. The API allows TECHNICIAN only once the
 * technician application is approved, and refuses CUSTOMER while technician jobs are
 * still assigned or paused (409 with a message the app shows as it is).
 */
export async function switchUserRole(newRole: 'CUSTOMER' | 'TECHNICIAN'): Promise<ApiUser | null> {
  await apiRequest<{ role: 'CUSTOMER' | 'TECHNICIAN'; changed: boolean }>('/api/v1/users/me/role', {
    method: 'PATCH',
    authenticated: true,
    body: { role: newRole },
  });
  const cached = await getCachedUser();
  if (cached) {
    const updated: ApiUser = { ...cached, role: newRole };
    await setCachedUser(updated);
    return updated;
  }
  return null;
}

/** Legacy / backward-compatibility aliases */
export async function findUserByPhone(phone: string): Promise<ApiUser | null> {
  const cached = await getCachedUser();
  if (cached?.phoneNumber && cleanAndNormalizePhone(cached.phoneNumber) === cleanAndNormalizePhone(phone)) {
    return cached;
  }
  return null;
}

/**
 * Signs in a customer or verified technician using their phone number and PIN.
 * Calls backend POST /api/v1/auth/login/pin.
 */
export async function loginWithPin(phoneNumber: string, pin: string): Promise<AuthTokensResponse> {
  const normalizedPhone = cleanAndNormalizePhone(phoneNumber);
  const cleanPin = pin.trim();

  const response = await apiRequest<AuthTokensResponse>('/api/v1/auth/login/pin', {
    method: 'POST',
    body: {
      phoneNumber: normalizedPhone,
      pin: cleanPin,
    },
  });

  if (response.accessToken && response.refreshToken) {
    await storeTokens(response.accessToken, response.refreshToken);
    await setCachedUser(response.user);
  }

  return response;
}

/**
 * Registers a new customer account using their phone number and a PIN.
 * Calls backend POST /api/v1/auth/register/pin, then immediately logs them in.
 */
export async function registerWithPin(
  fullName: string,
  phoneNumber: string,
  pin: string,
): Promise<AuthTokensResponse> {
  const normalizedPhone = cleanAndNormalizePhone(phoneNumber);
  const trimmedName = fullName.trim();
  const cleanPin = pin.trim();

  await apiRequest<{ message: string; user: ApiUser }>('/api/v1/auth/register/pin', {
    method: 'POST',
    body: {
      fullName: trimmedName,
      phoneNumber: normalizedPhone,
      pin: cleanPin,
    },
  });

  return loginWithPin(normalizedPhone, cleanPin);
}

/**
 * Signs in an account using a password.
 * Calls backend POST /api/v1/auth/login/password.
 */
export async function loginWithPassword(phoneNumber: string, password: string): Promise<AuthTokensResponse> {
  const normalizedPhone = cleanAndNormalizePhone(phoneNumber);

  const response = await apiRequest<AuthTokensResponse>('/api/v1/auth/login/password', {
    method: 'POST',
    body: {
      phoneNumber: normalizedPhone,
      password,
    },
  });

  if (response.accessToken && response.refreshToken) {
    await storeTokens(response.accessToken, response.refreshToken);
    await setCachedUser(response.user);
  }

  return response;
}

/**
 * Replaces a forgotten PIN using the SMS code from requestLoginOtp, and signs in.
 * Calls backend POST /api/v1/auth/pin/reset. Any other session for the account ends.
 */
export async function resetPin(phoneNumber: string, otp: string, newPin: string): Promise<AuthTokensResponse> {
  const response = await apiRequest<AuthTokensResponse>('/api/v1/auth/pin/reset', {
    method: 'POST',
    body: { phoneNumber: cleanAndNormalizePhone(phoneNumber), otp: otp.trim(), newPin: newPin.trim() },
  });
  if (response.accessToken && response.refreshToken) {
    await storeTokens(response.accessToken, response.refreshToken);
    await setCachedUser(response.user);
  }
  return response;
}

/**
 * Changes the signed-in account's PIN.
 * Calls backend PATCH /api/v1/auth/pin.
 */
export function changePin(currentPin: string, newPin: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>('/api/v1/auth/pin', {
    method: 'PATCH',
    authenticated: true,
    body: { currentPin: currentPin.trim(), newPin: newPin.trim() },
  });
}

function getApiOrigin(): string {
  const raw =
    process.env.EXPO_PUBLIC_API_URL ||
    process.env.EXPO_PUBLIC_API_BASE_URL ||
    process.env.EXPO_PUBLIC_BACKEND_BASE_URL ||
    '';
  return raw.trim().replace(/\/+$/, '').replace(/\/api\/v1$/i, '');
}

/** Resolves a backend-relative asset path (e.g. `/api/v1/users/.../avatar`) against the API origin. */
export function resolveServerAssetUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('file://') || trimmed.startsWith('content://') || trimmed.startsWith('data:')) {
    return trimmed;
  }
  const origin = getApiOrigin();
  if (!origin) return undefined;
  const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${origin}${path}`;
}

/** Uploads a local profile photo to the backend so it syncs across all devices. */
export async function uploadMyAvatar(localUri: string): Promise<ApiUser> {
  const token = await getAccessToken();
  if (!token) throw new Error(tr().common.signInAgainForPhoto);

  const lower = localUri.toLowerCase();
  const mimeType = lower.endsWith('.png')
    ? 'image/png'
    : lower.endsWith('.webp')
      ? 'image/webp'
      : 'image/jpeg';
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';

  const form = new FormData();
  form.append('file', {
    uri: localUri,
    name: `avatar.${ext}`,
    type: mimeType,
  } as any);

  const origin = getApiOrigin();
  if (!origin) throw new Error('API URL is not configured.');
  const response = await fetch(`${origin}/api/v1/users/me/avatar`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });

  if (!response.ok) {
    let message = tr().common.photoUploadFailed;
    try {
      const body = await response.json();
      if (typeof body?.message === 'string') message = body.message;
      else if (Array.isArray(body?.message) && body.message[0]) message = String(body.message[0]);
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  const user = (await response.json()) as ApiUser;
  await setCachedUser(user);
  return user;
}

/** Removes the current user's profile photo from the backend. */
export async function deleteMyAvatar(): Promise<ApiUser> {
  const user = await apiRequest<ApiUser>('/api/v1/users/me/avatar', {
    method: 'DELETE',
    authenticated: true,
  });
  await setCachedUser(user);
  return user;
}
