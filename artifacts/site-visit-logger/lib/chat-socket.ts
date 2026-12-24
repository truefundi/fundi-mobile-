import { AppState, type AppStateStatus } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { getAccessToken } from '@/lib/auth-session';

/**
 * Shared Socket.IO connection to the backend `/chat` namespace.
 *
 * - Authenticates with the stored access token on every (re)connect.
 * - Tracks joined rooms with reference counts and re-joins them after reconnects.
 * - Retries after server-initiated disconnects (e.g. an expired token was refreshed)
 *   and when the app returns to the foreground.
 *
 * Consumers must treat the socket as best effort: when `status` is not
 * `connected`, they fall back to REST polling (see `hooks/useChatRoom.ts`).
 */

export type ChatSocketStatus = 'idle' | 'connecting' | 'connected' | 'disconnected';

type Listener = (payload: any) => void;

const RETRY_BASE_MS = 2_000;
const RETRY_MAX_MS = 30_000;

let socket: Socket | null = null;
let status: ChatSocketStatus = 'idle';
let users = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let appStateSub: { remove: () => void } | null = null;
const statusListeners = new Set<(status: ChatSocketStatus) => void>();
type RoomState = {
  /** Screens showing this room. */
  users: number;
  /** The server confirmed the join: its events really arrive. */
  live: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  listeners: Set<(live: boolean) => void>;
};
const joinedRooms = new Map<string, RoomState>();
/** How long the server gets to confirm a join before it is asked again. */
const JOIN_TIMEOUT_MS = 1_500;
const JOIN_RETRY_MAX_MS = 15_000;
const eventListeners = new Map<string, Set<Listener>>();

function setStatus(next: ChatSocketStatus) {
  if (status === next) return;
  status = next;
  statusListeners.forEach((listener) => listener(next));
}

function socketUrl(): string | null {
  const raw =
    process.env.EXPO_PUBLIC_API_URL ||
    process.env.EXPO_PUBLIC_API_BASE_URL ||
    process.env.EXPO_PUBLIC_BACKEND_BASE_URL;
  if (!raw) return null;
  const base = raw.trim().replace(/\/+$/, '').replace(/\/api\/v1$/i, '');
  return base ? `${base}/chat` : null;
}

function clearRetry() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
}

function scheduleRetry() {
  if (!users || retryTimer) return;
  const delay = Math.min(RETRY_BASE_MS * 2 ** retryAttempt, RETRY_MAX_MS);
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (users && socket && !socket.connected) {
      setStatus('connecting');
      socket.connect();
    }
  }, delay);
}

function setRoomLive(room: RoomState, live: boolean) {
  if (room.live === live) return;
  room.live = live;
  room.listeners.forEach((listener) => listener(live));
}

/**
 * Asks to join until the server confirms. It identifies the user only after the
 * connection opens and refuses a join that arrives sooner, without answering it.
 */
function joinOnSocket(roomId: string, attempt = 0) {
  const room = joinedRooms.get(roomId);
  if (!room || !socket?.connected) return;
  if (room.timer) clearTimeout(room.timer);
  const asked = socket;
  room.timer = setTimeout(
    () => joinOnSocket(roomId, attempt + 1),
    Math.min(JOIN_TIMEOUT_MS * 2 ** attempt, JOIN_RETRY_MAX_MS),
  );
  asked.emit('chat:join', { roomId }, (reply?: { joined?: boolean }) => {
    if (!reply?.joined || joinedRooms.get(roomId) !== room || !asked.connected) return;
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
    setRoomLive(room, true);
  });
}

function handleAppState(next: AppStateStatus) {
  if (next === 'active' && users && socket && !socket.connected) {
    clearRetry();
    retryAttempt = 0;
    setStatus('connecting');
    socket.connect();
  }
}

function ensureSocket(): Socket | null {
  if (socket) return socket;
  const url = socketUrl();
  if (!url) {
    setStatus('disconnected');
    return null;
  }

  socket = io(url, {
    transports: ['websocket', 'polling'],
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: RETRY_BASE_MS,
    reconnectionDelayMax: RETRY_MAX_MS,
    // Called on every connection attempt so a refreshed token is picked up.
    auth: (cb) => {
      getAccessToken()
        .then((accessToken) => cb({ accessToken: accessToken ?? '' }))
        .catch(() => cb({ accessToken: '' }));
    },
  });

  socket.on('connect', () => {
    clearRetry();
    retryAttempt = 0;
    setStatus('connected');
    joinedRooms.forEach((_room, roomId) => joinOnSocket(roomId));
  });
  socket.on('disconnect', (reason) => {
    setStatus(users ? 'disconnected' : 'idle');
    joinedRooms.forEach((room) => {
      if (room.timer) clearTimeout(room.timer);
      room.timer = null;
      setRoomLive(room, false);
    });
    // The server drops unauthenticated sockets; the client will not retry those on its own.
    if (reason === 'io server disconnect') scheduleRetry();
  });
  socket.on('connect_error', () => {
    setStatus('disconnected');
  });
  socket.onAny((event: string, payload: unknown) => {
    eventListeners.get(event)?.forEach((listener) => {
      try {
        listener(payload);
      } catch (error) {
        console.warn(`Chat socket listener for ${event} failed.`, error);
      }
    });
  });

  return socket;
}

/** Starts (or reuses) the shared connection. Call the returned function to release it. */
export function acquireChatSocket(): () => void {
  users += 1;
  const current = ensureSocket();
  if (!appStateSub) appStateSub = AppState.addEventListener('change', handleAppState);
  if (current && !current.connected) {
    setStatus('connecting');
    current.connect();
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    users = Math.max(0, users - 1);
    if (users === 0) {
      clearRetry();
      appStateSub?.remove();
      appStateSub = null;
      socket?.disconnect();
      setStatus('idle');
    }
  };
}

/**
 * Joins a room's broadcast channel; re-joined automatically after reconnects.
 * `onLive` reports whether the room's events are really arriving.
 */
export function joinChatRoom(roomId: string, onLive?: (live: boolean) => void): () => void {
  let room = joinedRooms.get(roomId);
  if (!room) {
    room = { users: 0, live: false, timer: null, listeners: new Set() };
    joinedRooms.set(roomId, room);
  }
  const joined = room;
  joined.users += 1;
  if (onLive) {
    joined.listeners.add(onLive);
    if (joined.live) onLive(true);
  }
  if (joined.users === 1) joinOnSocket(roomId);
  let left = false;
  return () => {
    if (left) return;
    left = true;
    if (onLive) joined.listeners.delete(onLive);
    joined.users -= 1;
    if (joined.users > 0) return;
    if (joined.timer) clearTimeout(joined.timer);
    joinedRooms.delete(roomId);
    if (socket?.connected) socket.emit('chat:leave', { roomId });
  };
}

export function onChatEvent(event: string, listener: Listener): () => void {
  const listeners = eventListeners.get(event) ?? new Set<Listener>();
  listeners.add(listener);
  eventListeners.set(event, listeners);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) eventListeners.delete(event);
  };
}

export function emitTyping(roomId: string, active: boolean) {
  if (socket?.connected) socket.emit('chat:typing', { roomId, active });
}

export function getChatSocketStatus(): ChatSocketStatus {
  return status;
}

export function subscribeChatSocketStatus(listener: (status: ChatSocketStatus) => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

/** Forces a fresh connection, e.g. after the user signs in with a new token. */
export function reconnectChatSocket() {
  if (!socket || !users) return;
  clearRetry();
  retryAttempt = 0;
  socket.disconnect();
  setStatus('connecting');
  socket.connect();
}
