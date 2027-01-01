import { AppState, type AppStateStatus } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { getAccessToken } from '@/lib/auth-session';

/**
 * Shared Socket.IO connection to the backend `/events` namespace.
 *
 * The backend uses it to push account-level events, notably `job:offer` to a
 * technician the moment a client routes a request to them, and
 * `notification:new` to any user. It authenticates with the stored access
 * token on every (re)connect; an unauthenticated socket simply receives
 * nothing, so callers must keep a polling fallback.
 */

type Listener = (payload: any) => void;

const SERVER_CLOSED_RETRY_MS = 3_000;

let socket: Socket | null = null;
let users = 0;
let appStateSub: { remove: () => void } | null = null;
const listeners = new Map<string, Set<Listener>>();

function handleAppState(next: AppStateStatus) {
  if (next === 'active' && users && socket && !socket.connected) socket.connect();
}

function ensureSocket(): Socket | null {
  if (socket) return socket;
  const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!base) return null;
  socket = io(`${base}/events`, {
    transports: ['websocket'],
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 2_000,
    reconnectionDelayMax: 30_000,
    auth: (cb) => {
      getAccessToken()
        .then((accessToken) => cb({ accessToken: accessToken ?? '' }))
        .catch(() => cb({ accessToken: '' }));
    },
  });
  socket.onAny(notify);
  // The server forgets what a phone follows when the connection drops.
  socket.on('connect', () => {
    sendWatchedTechnicians();
    notify('connect', undefined);
  });
  socket.on('disconnect', (reason) => {
    notify('disconnect', undefined);
    // Closed by the server, for example while it restarts: only then it does not retry by itself.
    if (reason === 'io server disconnect') {
      setTimeout(() => {
        if (users && socket && !socket.active) socket.connect();
      }, SERVER_CLOSED_RETRY_MS);
    }
  });
  return socket;
}

function notify(event: string, payload: unknown) {
  listeners.get(event)?.forEach((listener) => {
    try {
      listener(payload);
    } catch (error) {
      console.warn(`Events socket listener for ${event} failed.`, error);
    }
  });
}

let watchedCategory: string | null = null;

function sendWatchedTechnicians() {
  if (!socket?.connected) return; // Sent once connected.
  if (watchedCategory) socket.emit('technicians:watch', { serviceCategoryId: watchedCategory });
  else socket.emit('technicians:unwatch');
}

/**
 * Asks for `technicians:availability` whenever somebody offering this service
 * turns their availability on or off. Call the returned function to stop.
 */
export function watchTechnicians(serviceCategoryId: string): () => void {
  watchedCategory = serviceCategoryId;
  sendWatchedTechnicians();
  return () => {
    if (watchedCategory !== serviceCategoryId) return;
    watchedCategory = null;
    sendWatchedTechnicians();
  };
}

export function isEventsSocketConnected(): boolean {
  return Boolean(socket?.connected);
}

/** Starts (or reuses) the shared connection. Call the returned function to release it. */
export function acquireEventsSocket(): () => void {
  users += 1;
  const current = ensureSocket();
  if (!appStateSub) appStateSub = AppState.addEventListener('change', handleAppState);
  if (current && !current.connected) current.connect();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    users = Math.max(0, users - 1);
    if (users === 0) {
      appStateSub?.remove();
      appStateSub = null;
      socket?.disconnect();
    }
  };
}

/** Connects again with the current token: the server only identifies a user when they connect. */
export function reconnectEventsSocket() {
  if (!socket || !users) return;
  socket.disconnect();
  socket.connect();
}

/** Listens for a server event, or for `connect` and `disconnect` of the connection itself. */
export function onAppEvent(event: string, listener: Listener): () => void {
  const set = listeners.get(event) ?? new Set<Listener>();
  set.add(listener);
  listeners.set(event, set);
  return () => {
    set.delete(listener);
    if (!set.size) listeners.delete(event);
  };
}
