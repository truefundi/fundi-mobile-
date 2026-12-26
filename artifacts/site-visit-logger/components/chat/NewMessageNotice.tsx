import React, { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { useChat } from '@/context/ChatContext';
import { useAuth } from '@/context/AuthContext';
import { useChatRooms } from '@/context/ChatRoomsContext';
import { useLanguage } from '@/context/LanguageContext';
import { isIncomingUnread } from '@/hooks/useChatRooms';
import { useColors } from '@/hooks/useColors';
import { describeChatMessage } from '@/lib/chat-rooms-api';
import { vibrate } from '@/lib/haptics';
import { isChatOpen } from '@/lib/open-chat';

const SHOWN_MS = 5_000;
const NATIVE = Platform.OS !== 'web';
const HIDDEN_Y = -160;

type Notice = { messageId: string; jobId: string; name: string; text: string };

/**
 * Announces a message that arrives while another screen is open: a card drops
 * in from the top, opens the chat on tap, and leaves by itself or when pushed
 * up. Works from the shared chat list, so it also catches messages that were
 * picked up by polling while the live connection was down.
 */
export function NewMessageNotice() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useLanguage();
  const { account } = useAuth();
  const { summaries, isLoading } = useChatRooms();
  const { threads, isReady } = useChat();
  const viewerId = account?.id;
  const [notice, setNotice] = useState<Notice | null>(null);
  const y = useRef(new Animated.Value(HIDDEN_Y)).current;
  /** The last message known in each room; null until the first load, which announces nothing. */
  const known = useRef<Map<string, string | undefined> | null>(null);
  const knownFor = useRef(viewerId);

  useEffect(() => {
    if (knownFor.current !== viewerId) {
      knownFor.current = viewerId;
      known.current = null;
    }
    if (isLoading) return;
    const before = known.current;
    known.current = new Map(summaries.map((s) => [s.room.id, s.lastMessage?.id]));
    if (!before) return;
    // Newest first, so several at once announce the latest one.
    const fresh = summaries.find(
      ({ room, lastMessage }) =>
        lastMessage &&
        before.get(room.id) !== lastMessage.id &&
        isIncomingUnread(lastMessage, viewerId) &&
        !isChatOpen(room),
    );
    if (!fresh?.lastMessage) return;
    const { room, lastMessage } = fresh;
    const asTechnician = room.members.find((member) => member.userId === viewerId)?.role === 'TECHNICIAN';
    const other = asTechnician ? room.job.customer : room.job.technician;
    void vibrate('medium');
    setNotice({
      messageId: lastMessage.id,
      jobId: room.jobId,
      name: other?.fullName?.trim() || (asTechnician ? t.chat.client : t.chat.technician),
      text: describeChatMessage(lastMessage, asTechnician ? 'TECHNICIAN' : 'CUSTOMER'),
    });
  }, [summaries, isLoading, viewerId, t]);

  // Price offers are announced the same way.
  const knownOffers = useRef<Set<string> | null>(null);
  const offersFor = useRef(viewerId);
  useEffect(() => {
    if (offersFor.current !== viewerId) {
      offersFor.current = viewerId;
      knownOffers.current = null;
    }
    if (!isReady) return;
    const before = knownOffers.current;
    const received = threads.flatMap((thread) => {
      const offer = [...thread.messages]
        .reverse()
        .find((m) => m.priceOffer && m.priceOffer.senderRole === thread.otherParticipantRole);
      return offer?.priceOffer ? [{ thread, id: offer.id, offer: offer.priceOffer }] : [];
    });
    knownOffers.current = new Set(received.map(({ id }) => id));
    if (!before) return;
    const fresh = received.find(
      ({ thread, id }) =>
        !before.has(id) &&
        thread.jobId &&
        Boolean(thread.unreadCount) &&
        !isChatOpen({ id: thread.id, jobId: thread.jobId }),
    );
    if (!fresh?.thread.jobId) return;
    void vibrate('medium');
    setNotice({
      messageId: fresh.id,
      jobId: fresh.thread.jobId,
      name: fresh.thread.otherParticipantName,
      text: t.chat.offerSnippet(`${fresh.offer.currency} ${fresh.offer.amount.toLocaleString()}`),
    });
  }, [threads, isReady, viewerId, t]);

  const close = useRef(() => {
    Animated.timing(y, { toValue: HIDDEN_Y, duration: 180, useNativeDriver: NATIVE }).start(({ finished }) => {
      if (finished) setNotice(null);
    });
  }).current;

  const shownId = notice?.messageId;
  useEffect(() => {
    if (!shownId) return;
    Animated.spring(y, { toValue: 0, useNativeDriver: NATIVE, bounciness: 4 }).start();
    const timer = setTimeout(close, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [shownId, close, y]);

  // Its chat was opened another way, for example from the list.
  const pathname = usePathname();
  const announcedJob = notice?.jobId;
  useEffect(() => {
    if (announcedJob && pathname.endsWith(`/chat/${announcedJob}`)) close();
  }, [pathname, announcedJob, close]);

  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 8,
      onPanResponderMove: (_e, g) => y.setValue(Math.min(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy < -24) close();
        else Animated.spring(y, { toValue: 0, useNativeDriver: NATIVE }).start();
      },
    }),
  );

  if (!notice) return null;
  return (
    <Animated.View
      {...pan.panHandlers}
      style={[styles.wrap, { top: insets.top + 8, transform: [{ translateY: y }] }]}
      accessibilityLiveRegion="polite"
      testID="new-message-notice"
    >
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Pressable
          style={styles.body}
          accessibilityRole="button"
          accessibilityLabel={`${t.chat.newMessageFrom(notice.name)}. ${notice.text}`}
          testID="new-message-open"
          onPress={() => {
            close();
            router.push({ pathname: '/chat/[id]', params: { id: notice.jobId } });
          }}
        >
          <ProfileAvatar name={notice.name} size={38} />
          <View style={styles.texts}>
            <Text numberOfLines={1} style={[styles.name, { color: colors.foreground }]}>{notice.name}</Text>
            <Text numberOfLines={2} style={[styles.text, { color: colors.mutedForeground }]}>{notice.text}</Text>
          </View>
        </Pressable>
        <Pressable onPress={close} hitSlop={8} accessibilityRole="button" accessibilityLabel={t.chat.dismissNotice} style={styles.close}>
          <Ionicons name="close" size={18} color={colors.mutedForeground} />
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 50, alignItems: 'center' },
  card: {
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    paddingLeft: 12,
    boxShadow: '0px 6px 20px rgba(0, 0, 0, 0.18)',
  },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  texts: { flex: 1 },
  name: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  text: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18 },
  close: { padding: 12 },
});
