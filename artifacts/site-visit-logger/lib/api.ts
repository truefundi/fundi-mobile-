import AsyncStorage from '@react-native-async-storage/async-storage';
import { setAuthTokenGetter, setBaseUrl } from '@workspace/api-client-react';
import { Platform } from 'react-native';
import { getAccessToken } from '@/lib/auth-session';
import { tr } from '@/i18n';

let configured = false;

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The whole error body, e.g. `expectedAmount` and `pricingDetails` on a price mismatch. */
    readonly details: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

type ApiRequestOptions = Omit<RequestInit, 'body'> & {
  authenticated?: boolean;
  body?: unknown;
};


/** Configure generated API requests once for the current Expo bundle. */
export function configureApi(): void {
  if (configured) return;

  setBaseUrl(process.env.EXPO_PUBLIC_API_URL ?? null);
  setAuthTokenGetter(getAccessToken);
  configured = true;
}

/** Renews the session; resolves to false when it could not. Set by lib/auth-api. */
let renewSession: ((usedToken: string | null) => Promise<boolean>) | null = null;
export function setSessionRenewal(renew: (usedToken: string | null) => Promise<boolean>) {
  renewSession = renew;
}

/** Runs a signed-in request; if its token has expired, renews the session and runs it once more. */
async function withRenewal<T>(request: () => Promise<T>): Promise<T> {
  const usedToken = await getAccessToken();
  try {
    return await request();
  } catch (error) {
    if (!usedToken || !(error instanceof ApiRequestError) || error.status !== 401) throw error;
    if (!(await renewSession?.(usedToken))) throw error;
    return request();
  }
}

export function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const request = () => requestOnce<T>(path, options);
  return options.authenticated ? withRenewal(request) : request();
}

async function requestOnce<T>(path: string, options: ApiRequestOptions): Promise<T> {
  configureApi();
  const baseUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!baseUrl) throw new Error('Set EXPO_PUBLIC_API_URL before making an API request.');

  const { authenticated = false, body, headers: requestHeaders, ...requestOptions } = options;
  const headers = new Headers(requestHeaders);
  if (body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
  if (authenticated) {
    const token = await getAccessToken();
    if (token) headers.set('authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${baseUrl}${path}`, {
    ...requestOptions,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const payload = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
    const message = payload?.message;
    throw new ApiRequestError(
      Array.isArray(message) ? message.join(' ') : typeof message === 'string' ? message : tr().common.requestFailed(response.status),
      response.status,
      payload,
    );
  }

  return data as T;
}

/** Uploads multipart form data without setting Content-Type manually. */
export function apiUpload<T>(path: string, body: FormData, method = 'POST'): Promise<T> {
  return withRenewal(() => uploadOnce<T>(path, body, method));
}

async function uploadOnce<T>(path: string, body: FormData, method: string): Promise<T> {
  configureApi();
  const baseUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!baseUrl) throw new Error('Set EXPO_PUBLIC_API_URL before making an API request.');

  const headers = new Headers();
  const token = await getAccessToken();
  if (token) headers.set('authorization', `Bearer ${token}`);

  if (Platform.OS !== 'web') {
    return new Promise<T>((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open(method, `${baseUrl}${path}`);
      headers.forEach((value, key) => request.setRequestHeader(key, value));
      request.onload = () => {
        const text = request.responseText;
        let data: unknown = null;
        if (text) {
          try {
            data = JSON.parse(text);
          } catch {
            data = text;
          }
        }
        if (request.status < 200 || request.status >= 300) {
          const payload = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
          const message = payload?.message;
          reject(new ApiRequestError(
            Array.isArray(message) ? message.join(' ') : typeof message === 'string' ? message : tr().common.requestFailed(request.status),
            request.status,
            payload,
          ));
          return;
        }
        resolve(data as T);
      };
      request.onerror = () => reject(new Error(tr().common.uploadNetworkError));
      request.onabort = () => reject(new Error(tr().common.uploadCancelled));
      request.ontimeout = () => reject(new Error(tr().common.uploadTimedOut));
      request.send(body);
    });
  }

  const response = await fetch(`${baseUrl}${path}`, { method, headers, body });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const payload = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
    const message = payload?.message;
    throw new ApiRequestError(
      Array.isArray(message) ? message.join(' ') : typeof message === 'string' ? message : tr().common.requestFailed(response.status),
      response.status,
      payload,
    );
  }

  return data as T;
}

/** Lightweight connectivity probe used during app startup and diagnostics. */
export async function checkApiHealth(): Promise<boolean> {
  try {
    const health = await apiRequest<{ services?: { api?: string } }>('/api/v1/health');
    return health.services?.api === 'up';
  } catch {
    return false;
  }
}