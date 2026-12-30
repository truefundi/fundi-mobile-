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
import { useWork } from '@/context/WorkContext';
import { waitingOffers } from '@/lib/job-offers';
import type { TechnicianOfferItem } from '@/lib/jobs-api';

const SHOWN_MS = 5_000;
const NATIVE = Platform.OS !== 'web';
const HIDDEN_Y = -160;

type Notice = { messageId: string; jobId: string; name: string; text: string };

/**
 * Announces what arrives while another screen is open, in cards that drop in
 * from the top and open the chat on tap. A message leaves by itself; a service
 * request stays until it is opened, dismissed, answered or runs out. Works from
 * the shared lists, so it also catches what was picked up by polling while the
 * live connection was down.
 */
export function NewMessageNotice() {
  const insets = useSafeAreaInsets();
  const { t } = useLanguage();
  const request = useRequestToAnnounce();
  const { account } = useAuth();
  const { summaries, isLoading } = useChatRooms();
  const { threads, isReady } = useChat();
  const viewerId = account?.id;
  const [notice, setNotice] = useState<Notice | null>(null);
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
    setNotice({
      messageId: fresh.id,
      jobId: fresh.thread.jobId,
      name: fresh.thread.otherParticipantName,
      text: t.chat.offerSnippet(`${fresh.offer.currency} ${fresh.offer.amount.toLocaleString()}`),
    });
  }, [threads, isReady, viewerId, t]);

  // Its chat was opened another way, for example from the list.
  const pathname = usePathname();
  const announcedJob = notice?.jobId;
  useEffect(() => {
    if (announcedJob && pathname.endsWith(`/chat/${announcedJob}`)) setNotice(null);
  }, [pathname, announcedJob]);

  if (!notice && !request.offer) return null;
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + 8 }]}>
      {request.offer ? (
        <NoticeCard
          key={request.offer.id}
          jobId={request.offer.job.id}
          name={request.offer.customer?.fullName?.trim() || t.chat.newClient}
          title={t.chat.newRequestFrom(request.offer.customer?.fullName?.trim() || t.chat.newClient)}
          text={`${request.offer.job.service} · ${request.offer.job.description}`}
          footer={
            request.minutesLeft === null ? t.chat.awaitingYourReply : t.chat.respondWithinMinutes(request.minutesLeft)
          }
          onClosed={request.dismiss}
          testID="new-request-notice"
        />
      ) : null}
      {notice ? (
        <NoticeCard
          key={notice.messageId}
          jobId={notice.jobId}
          name={notice.name}
          title={notice.name}
          label={t.chat.newMessageFrom(notice.name)}
          text={notice.text}
          shownMs={SHOWN_MS}
          onClosed={() => setNotice((current) => (current?.messageId === notice.messageId ? null : current))}
          testID="new-message-notice"
        />
      ) : null}
    </View>
  );
}

/** The newest unanswered request the technician has not opened or dismissed yet. */
function useRequestToAnnounce() {
  const { technicianOffers } = useWork();
  const pathname = usePathname();
  const [now, setNow] = useState(() => Date.now());
  // By offer, so the same request sent again is announced again.
  const [handled, setHandled] = useState<ReadonlySet<string>>(new Set());
  const waiting = waitingOffers(technicianOffers, Math.max(now, Date.now()));

  const isOnScreen = (offer: TechnicianOfferItem) => pathname.endsWith(`/chat/${offer.job.id}`);
  const onScreenId = waiting.find(isOnScreen)?.id;
  useEffect(() => {
    if (onScreenId) setHandled((ids) => new Set(ids).add(onScreenId));
  }, [onScreenId]);

  // Keeps the time left current and takes the card away once the request runs out.
  const anyWaiting = waiting.length > 0;
  useEffect(() => {
    if (!anyWaiting) return;
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [anyWaiting]);

  const offer = waiting
    .filter((item) => !handled.has(item.id) && !isOnScreen(item))
    .sort((a, b) => Date.parse(b.offeredAt ?? '') - Date.parse(a.offeredAt ?? ''))[0];
  const offerId = offer?.id;
  return {
    offer,
    minutesLeft: offer?.expiresAt ? Math.max(1, Math.ceil((Date.parse(offer.expiresAt) - Date.now()) / 60_000)) : null,
    dismiss: () => {
      if (offerId) setHandled((ids) => new Set(ids).add(offerId));
    },
  };
}

type NoticeCardProps = {
  jobId: string;
  name: string;
  title: string;
  /** Read out instead of the title. */
  label?: string;
  text: string;
  footer?: string;
  /** Leaves by itself after this long; stays when not given. */
  shownMs?: number;
  onClosed: () => void;
  testID: string;
};

function NoticeCard({ jobId, name, title, label = title, text, footer, shownMs, onClosed, testID }: NoticeCardProps) {
  const colors = useColors();
  const router = useRouter();
  const { t } = useLanguage();
  const y = useRef(new Animated.Value(HIDDEN_Y)).current;
  const onClosedRef = useRef(onClosed);
  useEffect(() => {
    onClosedRef.current = onClosed;
  });

  const close = useRef(() => {
    Animated.timing(y, { toValue: HIDDEN_Y, duration: 180, useNativeDriver: NATIVE }).start(({ finished }) => {
      if (finished) onClosedRef.current();
    });
  }).current;

  useEffect(() => {
    void vibrate('medium');
    Animated.spring(y, { toValue: 0, useNativeDriver: NATIVE, bounciness: 4 }).start();
    if (!shownMs) return;
    const timer = setTimeout(close, shownMs);
    return () => clearTimeout(timer);
  }, [shownMs, close, y]);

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

  return (
    <Animated.View
      {...pan.panHandlers}
      style={[styles.slot, { transform: [{ translateY: y }] }]}
      accessibilityLiveRegion="polite"
      testID={testID}
    >
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: footer ? colors.primary : colors.border }]}>
        <Pressable
          style={styles.body}
          accessibilityRole="button"
          accessibilityLabel={[label, text, footer].filter(Boolean).join('. ')}
          testID={`${testID}-open`}
          onPress={() => {
            close();
            router.push({ pathname: '/chat/[id]', params: { id: jobId } });
          }}
        >
          <ProfileAvatar name={name} size={38} />
          <View style={styles.texts}>
            <Text numberOfLines={1} style={[styles.name, { color: colors.foreground }]}>{title}</Text>
            <Text numberOfLines={2} style={[styles.text, { color: colors.mutedForeground }]}>{text}</Text>
            {footer ? <Text numberOfLines={1} style={[styles.footer, { color: colors.primary }]}>{footer}</Text> : null}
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
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 50, gap: 8 },
  slot: { width: '100%', alignItems: 'center' },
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
  footer: { fontFamily: 'Inter_600SemiBold', fontSize: 12, marginTop: 3 },
  close: { padding: 12 },
});
