import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as ExpoNotifications from 'expo-notifications';
import { useAuth } from '@/context/AuthContext';
import { tr } from '@/i18n';
import { useChatSocketStatus } from '@/hooks/useChatSocketStatus';
import {
  listChatRoomMessages,
  forViewer,
  listChatRooms,
  markChatRoomDelivered,
  type BackendChatMessage,
  type BackendChatRoom,
  type ChatMessagePage,
} from '@/lib/chat-rooms-api';
import { joinChatRoom, onChatEvent, type ChatSocketStatus } from '@/lib/chat-socket';
import { chatPush } from '@/lib/chat-push';
import { isChatOpen } from '@/lib/open-chat';

/** Messages fetched per room to derive the preview and unread badge. */
const PREVIEW_PAGE_SIZE = 50;
/** Unread messages counted per chat before the badge says 99+. */
const MAX_COUNTED = 100;
/** REST refresh interval while the realtime socket is unavailable. */
const OFFLINE_POLL_MS = 30_000;

export type ChatRoomSummary = {
  room: BackendChatRoom;
  lastMessage: BackendChatMessage | null;
  unreadCount: number;
  /** True when every fetched message was unread, so the real count may be higher. */
  unreadCapped: boolean;
  /** Timestamp used for ordering and the row's time label. */
  activityAt: string;
};

export function isIncomingUnread(message: BackendChatMessage, viewerId?: string): boolean {
  return Boolean(
    viewerId &&
      message.senderId &&
      message.senderId !== viewerId &&
      !message.readByViewer &&
      !message.readBy.some((receipt) => receipt.userId === viewerId) &&
      !message.isTombstone &&
      !message.isBlocked,
  );
}

function summarize(
  room: BackendChatRoom,
  messages: BackendChatMessage[] | null,
  hasMore: boolean,
  viewerId?: string,
): ChatRoomSummary {
  const lastMessage = messages?.[0] ?? null;
  const unreadCount = messages ? messages.filter((m) => isIncomingUnread(m, viewerId)).length : 0;
  return {
    room,
    lastMessage,
    unreadCount,
    unreadCapped: hasMore && unreadCount === (messages?.length ?? 0),
    activityAt: lastMessage?.createdAt ?? room.updatedAt,
  };
}

/** The newest messages, reading further back while all of them are unread so the count is right. */
async function loadPreview(roomId: string, viewerId: string): Promise<ChatMessagePage> {
  const page = await listChatRoomMessages(roomId, PREVIEW_PAGE_SIZE);
  while (
    page.nextCursor &&
    page.items.length < MAX_COUNTED &&
    page.items.every((message) => isIncomingUnread(message, viewerId))
  ) {
    const older = await listChatRoomMessages(roomId, PREVIEW_PAGE_SIZE, page.nextCursor).catch(() => null);
    if (!older?.items.length) break;
    page.items = [...page.items, ...older.items];
    page.nextCursor = older.nextCursor;
  }
  return page;
}

function sortSummaries(list: ChatRoomSummary[]): ChatRoomSummary[] {
  return [...list].sort((a, b) => new Date(b.activityAt).getTime() - new Date(a.activityAt).getTime());
}

/**
 * Loads the signed-in member's job chat rooms with last-message previews and
 * unread counts, keeps them live over the chat socket, and falls back to
 * periodic REST refreshes while the socket is down.
 *
 * Runs once for the whole app, in `ChatRoomsProvider`: the Chats list, the
 * count on the tab and the new-message notice all read the same rooms.
 */
export function useChatRoomsState() {
  const { account } = useAuth();
  const viewerId = account?.id;
  const socketStatus: ChatSocketStatus = useChatSocketStatus(Boolean(account));
  const [summaries, setSummaries] = useState<ChatRoomSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);
  const hasLoaded = useRef(false);

  /** Tells the sender that a message reached this phone; once per message. */
  const acknowledged = useRef(new Map<string, string>());
  const acknowledge = useCallback((roomId: string, messageId: string) => {
    if (acknowledged.current.get(roomId) === messageId) return;
    acknowledged.current.set(roomId, messageId);
    markChatRoomDelivered(roomId, messageId).catch(() => {
      // The next load tries again.
      if (acknowledged.current.get(roomId) === messageId) acknowledged.current.delete(roomId);
    });
  }, []);

  const load = useCallback(
    async (mode: 'initial' | 'refresh' | 'silent' = 'silent') => {
      if (!viewerId) {
        setSummaries([]);
        setIsLoading(false);
        return;
      }
      const seq = ++requestSeq.current;
      if (mode === 'initial' && !hasLoaded.current) setIsLoading(true);
      if (mode === 'refresh') setIsRefreshing(true);
      try {
        const rooms = await listChatRooms();
        const pages = await Promise.allSettled(
          rooms.map((room) => loadPreview(room.id, viewerId)),
        );
        if (seq !== requestSeq.current) return;
        setSummaries(
          sortSummaries(
            rooms.map((room, index) => {
              const page = pages[index];
              return page.status === 'fulfilled'
                ? summarize(room, page.value.items, Boolean(page.value.nextCursor), viewerId)
                : summarize(room, null, false, viewerId);
            }),
          ),
        );
        setError(null);
        hasLoaded.current = true;
        rooms.forEach((room, index) => {
          const page = pages[index];
          if (page.status !== 'fulfilled') return;
          const newest = page.value.items.find((m) => m.senderId && m.senderId !== viewerId);
          if (newest?.deliveredAt === null) acknowledge(room.id, newest.id);
        });
      } catch (err) {
        if (seq !== requestSeq.current) return;
        setError(err instanceof Error ? err.message : tr().chat.unableToLoadChats);
      } finally {
        if (seq === requestSeq.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [viewerId, acknowledge],
  );

  // Load on sign-in, start over for another account, and catch up when the app comes back.
  useEffect(() => {
    hasLoaded.current = false;
    requestSeq.current += 1;
    setSummaries([]);
    setError(null);
    void load('initial');
    if (!viewerId) return;
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load('silent');
    });
    return () => appState.remove();
  }, [viewerId, load]);

  // Catch up after a reconnect, and poll while realtime delivery is unavailable.
  const previousStatus = useRef(socketStatus);
  useEffect(() => {
    if (socketStatus === 'connected' && previousStatus.current !== 'connected' && hasLoaded.current) {
      void load('silent');
    }
    previousStatus.current = socketStatus;
    if (socketStatus === 'connected' || !viewerId) return;
    const timer = setInterval(() => void load('silent'), OFFLINE_POLL_MS);
    return () => clearInterval(timer);
  }, [socketStatus, viewerId, load]);

  // Subscribe to every visible room so new messages update previews in real time.
  const roomIds = useMemo(() => summaries.map((s) => s.room.id).sort().join(','), [summaries]);
  useEffect(() => {
    if (!roomIds) return;
    const leaves = roomIds.split(',').map((roomId) => joinChatRoom(roomId));
    return () => leaves.forEach((leave) => leave());
  }, [roomIds]);

  useEffect(() => {
    let reloadTimer: ReturnType<typeof setTimeout> | null = null;
    const reloadSoon = () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => void load('silent'), 400);
    };

    const offNew = onChatEvent('chat:message:new', (live: BackendChatMessage) => {
      const message = forViewer(live, viewerId);
      if (message.senderId && message.senderId !== viewerId && message.deliveredAt === null) {
        acknowledge(message.roomId, message.id);
      }
      setSummaries((current) => {
        const index = current.findIndex((s) => s.room.id === message.roomId);
        if (index < 0) {
          reloadSoon();
          return current;
        }
        const existing = current[index];
        if (existing.lastMessage?.id === message.id) return current;
        const next = [...current];
        next[index] = {
          ...existing,
          lastMessage: message,
          activityAt: message.createdAt,
          // A message landing in the chat on screen is read at once.
          unreadCount:
            existing.unreadCount +
            (isIncomingUnread(message, viewerId) && !isChatOpen(existing.room) ? 1 : 0),
        };
        return sortSummaries(next);
      });
    });
    // The phone alert can arrive while the live connection is down.
    const offPush =
      Platform.OS === 'web'
        ? null
        : ExpoNotifications.addNotificationReceivedListener((received) => {
            const pushed = chatPush(received);
            if (!pushed) return;
            setSummaries((current) => {
              const room = current.find((s) => s.room.id === pushed.roomId);
              if (!room || room.lastMessage?.id !== pushed.messageId) reloadSoon();
              return current;
            });
          });
    const replace = (live: BackendChatMessage) =>
      setSummaries((current) =>
        current.map((s) =>
          s.lastMessage?.id === live.id ? { ...s, lastMessage: forViewer(live, viewerId) } : s,
        ),
      );
    const offDelivered = onChatEvent(
      'chat:message:delivered',
      (receipt: { roomId?: string; userId?: string; deliveredAt?: string }) => {
        if (!receipt?.userId || receipt.userId === viewerId) return;
        setSummaries((current) =>
          current.map((s) => {
            const last = s.lastMessage;
            if (s.room.id !== receipt.roomId || !last || last.senderId !== viewerId || last.deliveredAt) return s;
            return { ...s, lastMessage: { ...last, deliveredAt: receipt.deliveredAt } };
          }),
        );
      },
    );
    const offUpdated = onChatEvent('chat:message:updated', replace);
    const offDeleted = onChatEvent('chat:message:deleted', replace);
    const offModerated = onChatEvent('chat:message:moderated', replace);
    const offRead = onChatEvent('chat:message:read', (receipt: { userId: string; messageId?: string; readAt?: string }) => {
      if (!receipt?.userId) return;
      if (receipt.userId === viewerId) {
        reloadSoon();
        return;
      }
      // The other side saw our last message: its tick changes in the list.
      setSummaries((current) =>
        current.map((s) => {
          const last = s.lastMessage;
          if (!last || last.id !== receipt.messageId || last.senderId !== viewerId || last.readByOtherSide) return s;
          return { ...s, lastMessage: { ...last, readByOtherSide: true } };
        }),
      );
    });
    const offRoom = onChatEvent('chat:room:updated', reloadSoon);
    const offJob = onChatEvent('chat:job:updated', reloadSoon);
    const offMember = onChatEvent('chat:member:moderated', reloadSoon);
    return () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      offNew();
      offPush?.remove();
      offUpdated();
      offDeleted();
      offModerated();
      offDelivered();
      offRead();
      offRoom();
      offJob();
      offMember();
    };
  }, [load, viewerId, acknowledge]);

  /** The chat was read on this device: its count goes at once, without waiting for the server. */
  const markRoomSeen = useCallback((roomId: string) => {
    setSummaries((current) =>
      current.map((s) => (s.room.id === roomId && s.unreadCount ? { ...s, unreadCount: 0, unreadCapped: false } : s)),
    );
  }, []);

  const refresh = useCallback(() => load('refresh'), [load]);
  const refreshQuietly = useCallback(() => load('silent'), [load]);

  return {
    summaries,
    markRoomSeen,
    refreshQuietly,
    isLoading,
    isRefreshing,
    error,
    socketStatus,
    refresh,
  };
}
