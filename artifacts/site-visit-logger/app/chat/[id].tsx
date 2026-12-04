import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppTextInput } from '@/components/ui/AppTextInput';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';

type ChatRoom = {
  id: string;
  jobId: string;
  status: string;
  unreadCount: number;
  firstUnreadMessageId: string | null;
  job: {
    status: string;
    workStatus: string;
    workStatusReason?: string | null;
    completionConfirmationDueAt?: string | null;
    cooperationStatus: string;
    cooperationConfirmations: {
      customerConfirmedAt: string | null;
      technicianConfirmedAt: string | null;
    };
    description: string;
    service: string | null;
  };
};
type ChatMessage = {
  id: string;
  senderId: string | null;
  senderRole: string;
  type: string;
  text: string | null;
  createdAt: string;
  readByViewer: boolean;
};

function compareMessages(a: ChatMessage, b: ChatMessage) {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Please try again.';
}

const WORK_STATUS_LABEL: Record<string, string> = {
  PENDING: 'Waiting for technician',
  HEADING_TO_LOCATION: 'Heading to location',
  ARRIVED: 'Arrived',
  IN_PROGRESS: 'In progress',
  ON_HOLD: 'On hold',
  COMPLETED: 'Completed',
};

const TECHNICIAN_ACTIONS: Record<
  string,
  { label: string; status: string }[]
> = {
  PENDING: [
    { label: 'Heading to location', status: 'HEADING_TO_LOCATION' },
    { label: 'Arrived', status: 'ARRIVED' },
    { label: 'In progress', status: 'IN_PROGRESS' },
    { label: 'Place on hold', status: 'ON_HOLD' },
    { label: 'Mark completed', status: 'COMPLETED' },
  ],
  HEADING_TO_LOCATION: [
    { label: 'Arrived', status: 'ARRIVED' },
    { label: 'In progress', status: 'IN_PROGRESS' },
    { label: 'Place on hold', status: 'ON_HOLD' },
    { label: 'Mark completed', status: 'COMPLETED' },
  ],
  ARRIVED: [
    { label: 'In progress', status: 'IN_PROGRESS' },
    { label: 'Place on hold', status: 'ON_HOLD' },
    { label: 'Mark completed', status: 'COMPLETED' },
  ],
  IN_PROGRESS: [
    { label: 'Place on hold', status: 'ON_HOLD' },
    { label: 'Mark completed', status: 'COMPLETED' },
  ],
  ON_HOLD: [
    { label: 'Resume work', status: 'IN_PROGRESS' },
    { label: 'Mark completed', status: 'COMPLETED' },
  ],
  COMPLETED: [],
};

export default function JobChatScreen() {
  const { id: jobId } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { account, apiRequest } = useAuth();
  const [room, setRoom] = useState<ChatRoom | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [holdReason, setHoldReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const messagesScrollRef = useRef<ScrollView>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const roomIdRef = useRef<string | null>(null);
  const unreadAnchorRef = useRef<string | null>(null);
  const initialPositionDoneRef = useRef(false);
  const initialReadAppliedRef = useRef(false);
  const readRequestInFlightRef = useRef(false);
  const lastReadThroughRef = useRef<ChatMessage | null>(null);
  const messageLayoutsRef = useRef(new Map<string, { y: number; height: number }>());
  const scrollMetricsRef = useRef({ offsetY: 0, viewportHeight: 0 });

  const markVisibleMessagesRead = useCallback(async () => {
    const roomId = roomIdRef.current;
    if (!roomId || readRequestInFlightRef.current) return;
    const { offsetY, viewportHeight } = scrollMetricsRef.current;
    if (!viewportHeight) return;
    const viewportBottom = offsetY + viewportHeight;
    const visibleUnread = messagesRef.current.filter((message) => {
      if (message.senderId === account?.id || message.readByViewer) return false;
      const layout = messageLayoutsRef.current.get(message.id);
      return (
        layout !== undefined &&
        layout.y < viewportBottom &&
        layout.y + layout.height > offsetY
      );
    });
    const target = visibleUnread[visibleUnread.length - 1];
    if (
      !target ||
      (lastReadThroughRef.current &&
        compareMessages(target, lastReadThroughRef.current) <= 0)
    ) {
      return;
    }

    readRequestInFlightRef.current = true;
    try {
      await apiRequest(`/api/v1/chat/rooms/${roomId}/read`, {
        method: 'POST',
        body: { messageId: target.id },
      });
      lastReadThroughRef.current = target;
      const nextMessages = messagesRef.current.map((message) =>
        message.senderId !== account?.id &&
        compareMessages(message, target) <= 0
          ? { ...message, readByViewer: true }
          : message,
      );
      messagesRef.current = nextMessages;
      setMessages(nextMessages);
    } catch (readError) {
      setError(messageOf(readError));
    } finally {
      readRequestInFlightRef.current = false;
    }
  }, [account?.id, apiRequest]);

  const positionAtUnreadMessage = useCallback(() => {
    if (initialPositionDoneRef.current || !messagesRef.current.length) return;
    const anchorId = unreadAnchorRef.current;
    const anchorLayout = anchorId
      ? messageLayoutsRef.current.get(anchorId)
      : undefined;
    if (anchorId && anchorLayout) {
      const offsetY = Math.max(0, anchorLayout.y - 12);
      scrollMetricsRef.current.offsetY = offsetY;
      messagesScrollRef.current?.scrollTo({
        y: offsetY,
        animated: false,
      });
      initialPositionDoneRef.current = true;
      requestAnimationFrame(() => void markVisibleMessagesRead());
    } else if (!anchorId && scrollMetricsRef.current.viewportHeight) {
      messagesScrollRef.current?.scrollToEnd({ animated: false });
      initialPositionDoneRef.current = true;
    }
  }, [markVisibleMessagesRead]);

  const load = useCallback(async () => {
    if (!jobId) return;
    const rooms = await apiRequest<ChatRoom[]>('/api/v1/chat/rooms', { method: 'GET' });
    const current = rooms.find((item) => item.jobId === jobId);
    if (!current) throw new Error('The chat for this job is not available yet.');
    roomIdRef.current = current.id;
    if (!initialPositionDoneRef.current) {
      unreadAnchorRef.current = current.firstUnreadMessageId;
    }
    setRoom(current);
    const response = await apiRequest<{ items: ChatMessage[] }>(
      `/api/v1/chat/rooms/${current.id}/messages?limit=100`,
      { method: 'GET' },
    );
    let nextMessages = response.items.slice().reverse();
    const unreadAnchorId = unreadAnchorRef.current;
    if (
      !initialPositionDoneRef.current &&
      unreadAnchorId &&
      !nextMessages.some((message) => message.id === unreadAnchorId)
    ) {
      const fromUnread = await apiRequest<{ items: ChatMessage[] }>(
        `/api/v1/chat/rooms/${current.id}/messages?limit=100&afterMessageId=${encodeURIComponent(unreadAnchorId)}`,
        { method: 'GET' },
      );
      const uniqueMessages = new Map<string, ChatMessage>(
        [...nextMessages, ...fromUnread.items].map(
          (message): [string, ChatMessage] => [message.id, message],
        ),
      );
      nextMessages = [...uniqueMessages.values()].sort(compareMessages);
      if (!nextMessages.some((message) => message.id === unreadAnchorId)) {
        throw new Error('The first unread message could not be loaded.');
      }
    }
    if (messagesRef.current.length) {
      const mergedMessages = new Map<string, ChatMessage>(
        messagesRef.current.map(
          (message): [string, ChatMessage] => [message.id, message],
        ),
      );
      for (const message of nextMessages) {
        mergedMessages.set(message.id, message);
      }
      nextMessages = [...mergedMessages.values()].sort(compareMessages);
    }
    if (
      !initialReadAppliedRef.current &&
      !readRequestInFlightRef.current &&
      current.unreadCount > 0 &&
      nextMessages.length
    ) {
      const latestMessage = nextMessages[nextMessages.length - 1];
      readRequestInFlightRef.current = true;
      try {
        await apiRequest(`/api/v1/chat/rooms/${current.id}/read`, {
          method: 'POST',
          body: { messageId: latestMessage.id },
        });
        initialReadAppliedRef.current = true;
        lastReadThroughRef.current = latestMessage;
        nextMessages = nextMessages.map((message) =>
          message.senderId !== account?.id &&
          compareMessages(message, latestMessage) <= 0
            ? { ...message, readByViewer: true }
            : message,
        );
      } catch (readError) {
        setError(messageOf(readError));
      } finally {
        readRequestInFlightRef.current = false;
      }
    } else if (
      !readRequestInFlightRef.current &&
      current.unreadCount === 0
    ) {
      initialReadAppliedRef.current = true;
    }
    messagesRef.current = nextMessages;
    setMessages(nextMessages);
    requestAnimationFrame(positionAtUnreadMessage);
  }, [apiRequest, jobId, positionAtUnreadMessage]);

  useEffect(() => {
    let active = true;
    messagesRef.current = [];
    roomIdRef.current = null;
    unreadAnchorRef.current = null;
    initialPositionDoneRef.current = false;
    initialReadAppliedRef.current = false;
    readRequestInFlightRef.current = false;
    lastReadThroughRef.current = null;
    messageLayoutsRef.current.clear();
    scrollMetricsRef.current = { offsetY: 0, viewportHeight: 0 };
    setMessages([]);
    setRoom(null);
    setLoading(true);
    setError('');
    const firstLoad = async () => {
      try {
        await load();
      } catch (loadError) {
        if (active) setError(messageOf(loadError));
      } finally {
        if (active) setLoading(false);
      }
    };
    void firstLoad();
    const interval = setInterval(() => {
      void load().catch((loadError: unknown) => {
        if (active) setError(messageOf(loadError));
      });
    }, 5000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [load]);

  const send = async () => {
    const text = draft.trim();
    if (!room || !text || sending) return;
    setSending(true);
    setError('');
    try {
      await apiRequest(`/api/v1/chat/rooms/${room.id}/messages`, {
        body: { text },
      });
      setDraft('');
      await load();
    } catch (sendError) {
      setError(messageOf(sendError));
    } finally {
      setSending(false);
    }
  };

  const updateStatus = async (status: string) => {
    if (!room) return;
    if (status === 'ON_HOLD' && !holdReason.trim()) {
      setError('Enter a reason before placing the job on hold.');
      return;
    }
    setError('');
    try {
      await apiRequest(
        `/api/v1/chat/rooms/${room.id}/status`,
        {
          method: 'PATCH',
          body: {
            status,
            ...(status === 'ON_HOLD' ? { reason: holdReason.trim() } : {}),
          },
        },
      );
      setHoldReason('');
      await load();
    } catch (statusError) {
      setError(messageOf(statusError));
    }
  };

  const confirmCooperation = async () => {
    if (!room) return;
    setError('');
    try {
      await apiRequest(
        `/api/v1/chat/rooms/${room.id}/cooperation/confirm`,
        { method: 'POST' },
      );
      await load();
    } catch (confirmationError) {
      setError(messageOf(confirmationError));
    }
  };

  const isTechnician = account?.role === 'TECHNICIAN';
  const currentStatus = room?.job.workStatus ?? 'PENDING';
  const cooperationConfirmed = room?.job.cooperationStatus === 'CONFIRMED';
  const myCooperationConfirmation = isTechnician
    ? room?.job.cooperationConfirmations.technicianConfirmedAt
    : room?.job.cooperationConfirmations.customerConfirmedAt;
  const technicianActions = TECHNICIAN_ACTIONS[currentStatus] ?? [];
  const canSend =
    room?.status === 'ACTIVE' &&
    room.job.status !== 'COMPLETED' &&
    room.job.status !== 'CANCELLED';

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.back}>
          <Feather name="arrow-left" size={20} color={colors.foreground} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={[styles.title, { color: colors.foreground }]}>Job chat</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {room?.job.service ?? 'Live job progress'}
          </Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <>
          {room ? (
            <View style={[styles.progress, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.progressLabel, { color: colors.mutedForeground }]}>JOB PROGRESS</Text>
              <Text style={[styles.progressValue, { color: colors.foreground }]}>
                {WORK_STATUS_LABEL[currentStatus] ?? currentStatus}
              </Text>
              {room.job.workStatusReason ? (
                <Text style={[styles.reason, { color: colors.mutedForeground }]}>
                  On hold: {room.job.workStatusReason}
                </Text>
              ) : null}
              {!cooperationConfirmed ? (
                <View style={styles.cooperation}>
                  <Text style={[styles.cooperationText, { color: colors.mutedForeground }]}>
                    Work progress unlocks after both sides confirm they agree to work together.
                  </Text>
                  {myCooperationConfirmation ? (
                    <Text style={[styles.cooperationText, { color: colors.success }]}>
                      You confirmed. Waiting for the other participant.
                    </Text>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      testID="confirm-cooperation"
                      onPress={() => void confirmCooperation()}
                      style={[styles.statusButton, { backgroundColor: colors.primary }]}
                    >
                      <Text style={[styles.statusButtonText, { color: colors.primaryForeground }]}>
                        Confirm cooperation
                      </Text>
                    </Pressable>
                  )}
                </View>
              ) : null}
              {isTechnician && cooperationConfirmed ? (
                <View style={styles.actionList}>
                  {technicianActions.map((action) => (
                    <Pressable
                      key={action.status}
                      accessibilityRole="button"
                      onPress={() => void updateStatus(action.status)}
                      style={[styles.statusButton, { backgroundColor: colors.secondary }]}
                    >
                      <Text style={[styles.statusButtonText, { color: colors.primary }]}>{action.label}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : currentStatus === 'COMPLETED' && room.job.status !== 'COMPLETED' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void updateStatus('COMPLETED')}
                  style={[styles.statusButton, { backgroundColor: colors.primary }]}
                >
                  <Text style={[styles.statusButtonText, { color: colors.primaryForeground }]}>
                    Confirm job completion
                  </Text>
                </Pressable>
              ) : null}
              {isTechnician &&
              cooperationConfirmed &&
              technicianActions.some((action) => action.status === 'ON_HOLD') ? (
                <AppTextInput
                  accessibilityLabel="Reason for putting the job on hold"
                  value={holdReason}
                  onChangeText={setHoldReason}
                  selectionColor={colors.primary}
                  placeholder="Reason for hold (required)"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.holdInput, { color: colors.foreground, borderColor: colors.border }]}
                />
              ) : null}
            </View>
          ) : null}
          <ScrollView
            ref={messagesScrollRef}
            style={styles.messages}
            contentContainerStyle={styles.messageList}
            keyboardShouldPersistTaps="handled"
            onLayout={(event) => {
              scrollMetricsRef.current.viewportHeight = event.nativeEvent.layout.height;
              positionAtUnreadMessage();
              void markVisibleMessagesRead();
            }}
            onContentSizeChange={() => {
              positionAtUnreadMessage();
              void markVisibleMessagesRead();
            }}
            onScroll={(event) => {
              scrollMetricsRef.current.offsetY = event.nativeEvent.contentOffset.y;
              scrollMetricsRef.current.viewportHeight =
                event.nativeEvent.layoutMeasurement.height;
              void markVisibleMessagesRead();
            }}
            scrollEventThrottle={250}
          >
            {messages.map((message) => {
              const own = message.senderId === account?.id;
              const senderLabel =
                message.senderRole === 'ADMIN'
                  ? 'Fundi admin'
                  : own
                    ? 'You'
                    : message.senderRole === 'TECHNICIAN'
                      ? 'Technician'
                      : 'Customer';
              return (
                <View
                  key={message.id}
                  onLayout={(event) => {
                    messageLayoutsRef.current.set(message.id, {
                      y: event.nativeEvent.layout.y,
                      height: event.nativeEvent.layout.height,
                    });
                    positionAtUnreadMessage();
                    void markVisibleMessagesRead();
                  }}
                  style={[
                    styles.message,
                    { backgroundColor: own ? colors.primary : colors.card },
                    own ? styles.ownMessage : styles.otherMessage,
                  ]}
                >
                  <Text
                    style={[
                      styles.sender,
                      { color: own ? colors.primaryForeground : colors.mutedForeground },
                    ]}
                  >
                    {senderLabel}
                  </Text>
                  <Text style={[styles.messageText, { color: own ? colors.primaryForeground : colors.foreground }]}>
                    {message.text ?? 'Message unavailable'}
                  </Text>
                  <Text style={[styles.time, { color: own ? colors.primaryForeground : colors.mutedForeground }]}>
                    {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
              );
            })}
          </ScrollView>
          {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
          <View style={[styles.composer, { borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 12) }]}>
            <AppTextInput
              accessibilityLabel="Write a message"
              value={draft}
              onChangeText={setDraft}
              selectionColor={colors.primary}
              placeholder="Message about this job…"
              placeholderTextColor={colors.mutedForeground}
              multiline
              editable={Boolean(canSend)}
              style={[styles.input, { color: colors.foreground, borderColor: colors.border }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send message"
              disabled={!draft.trim() || sending || !canSend}
              onPress={() => void send()}
              style={[styles.sendButton, { backgroundColor: colors.primary }]}
            >
              <Feather name="send" size={17} color={colors.primaryForeground} />
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderBottomWidth: 1 },
  back: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1 },
  title: { fontSize: 18, fontWeight: '700' },
  subtitle: { fontSize: 12, marginTop: 2 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  progress: { margin: 14, padding: 14, borderRadius: 14, borderWidth: 1 },
  progressLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 1.1 },
  progressValue: { fontSize: 17, fontWeight: '700', marginTop: 4 },
  reason: { fontSize: 12, marginTop: 5 },
  actionList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  statusButton: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, marginTop: 10 },
  statusButtonText: { fontWeight: '700', fontSize: 12 },
  cooperation: { gap: 7, marginTop: 10 },
  cooperationText: { fontSize: 12, lineHeight: 17 },
  holdInput: { borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 10, fontSize: 13 },
  messages: { flex: 1 },
  messageList: { padding: 14, gap: 10 },
  message: { maxWidth: '84%', borderRadius: 14, padding: 11 },
  ownMessage: { alignSelf: 'flex-end' },
  otherMessage: { alignSelf: 'flex-start' },
  sender: { fontSize: 10, fontWeight: '700', marginBottom: 3 },
  messageText: { fontSize: 14, lineHeight: 20 },
  time: { fontSize: 10, marginTop: 4, alignSelf: 'flex-end' },
  error: { paddingHorizontal: 14, paddingBottom: 8, fontSize: 12 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, padding: 12, borderTopWidth: 1 },
  input: { flex: 1, maxHeight: 96, minHeight: 42, borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 },
  sendButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});
