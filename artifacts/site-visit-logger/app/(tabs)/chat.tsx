import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { localeTag } from '@/i18n';
import { useTabScreenPadding } from '@/hooks/useTabScreenPadding';
import { useChat, type ChatThread, type ServiceOffer } from '@/context/ChatContext';
import { useFundi } from '@/context/FundiContext';
import { useAuth } from '@/context/AuthContext';
import { useWork } from '@/context/WorkContext';
import { AppHeader } from '@/components/ui/AppHeader';
import { PageHeading } from '@/components/ui/PageHeading';
import { ProfileAvatar, computeParticipantInitials } from '@/components/ui/ProfileAvatar';
import { getServiceIcon } from '@/lib/categories-api';
import { MessageTicks } from '@/components/chat/MessageTicks';
import { describeChatMessage, pickRoomForJob, receiptOf, type ReceiptState } from '@/lib/chat-rooms-api';
import { unreadLabel, useChatRooms } from '@/context/ChatRoomsContext';
import { isRoomOver, latestOffers, offerState } from '@/lib/job-offers';
import type { ChatRoomSummary } from '@/hooks/useChatRooms';
import { useDisputes } from '@/context/DisputeContext';
import { SkeletonRows } from '@/components/ui/Skeleton';

export { computeParticipantInitials as getParticipantInitial };

/** How long an expired or cancelled request stays in a technician's list. */
const CLOSED_REQUEST_DAYS = 30;

/** Smart relative timestamp for a conversation row. */
function formatChatTime(isoString: string, yesterday: string, locale: string): string {
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diffDays = Math.floor((startOfToday - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86_400_000);
  if (diffDays <= 0) return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (diffDays === 1) return yesterday;
  if (diffDays < 7) return date.toLocaleDateString(locale, { weekday: 'short' });
  return date.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: '2-digit' });
}

function truncate(text: string, max = 55) {
  return text.length > max ? `${text.slice(0, max).trim()}…` : text;
}

type RowModel = {
  key: string;
  name: string;
  avatarUri?: string;
  serviceName?: string;
  snippet: string;
  timeLabel: string;
  unreadLabel: string | null;
  statusTag?: { label: string; tone: 'muted' | 'warning' | 'sos' };
  /** Our own last message: whether the other side has seen it. */
  receipt?: ReceiptState;
  /** Where the job stands, for the filters. */
  stage: 'active' | 'completed' | 'expired' | 'cancelled';
  onPress: () => void;
};

type ChatFilter = 'all' | 'unread' | RowModel['stage'];


export default function ChatTabScreen() {
  const colors = useColors();
  const { t, language } = useLanguage();
  const bottomPadding = useTabScreenPadding();
  const router = useRouter();
  const { threadId: requestedThreadId } = useLocalSearchParams<{ threadId?: string }>();
  const { account } = useAuth();
  const { getJob, jobs } = useFundi();
  const { threads, refreshConversations, error: negotiationError } = useChat();
  const { getDisputeForJob } = useDisputes();
  const rooms = useChatRooms();
  const { refreshQuietly } = rooms;
  useFocusEffect(
    useCallback(() => {
      void refreshQuietly();
    }, [refreshQuietly]),
  );
  const [filter, setFilter] = useState<ChatFilter>('all');
  const { technicianOffers, refreshJobs, actingAsTechnician } = useWork();
  // The list follows the mode: a technician who is hiring sees the client side.
  const isTechnician = actingAsTechnician;

  // Re-render periodically so request countdowns stay current and expired ones drop off.
  const [now, setNow] = useState(() => Date.now());
  const hasRequests = technicianOffers.length > 0;
  useEffect(() => {
    if (!hasRequests) return;
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [hasRequests]);

  // Deep links into the tab with a thread id open the conversation directly.
  useEffect(() => {
    if (requestedThreadId) {
      router.replace({ pathname: '/chat/[id]', params: { id: requestedThreadId } });
    }
  }, [requestedThreadId, router]);

  /**
   * One row per job. A job can be backed by a routed request, a price
   * negotiation and one or more chat rooms (one per assignment); they are all
   * the same chat, so they merge into a single row that always opens
   * `/chat/<jobId>` and keeps its identity as the job moves through its stages.
   */
  const rows = useMemo<RowModel[]>(() => {
    const text = t.chat;
    const locale = localeTag(language);
    const chatTime = (iso: string) => formatChatTime(iso, text.yesterday, locale);
    const roomStatusTag: Record<string, RowModel['statusTag']> = {
      COMPLETED: { label: t.completed, tone: 'muted' },
      DISABLED: { label: text.chatClosed, tone: 'warning' },
    };
    type Entry = RowModel & { at: number; pinned: boolean };
    const entries = new Map<string, Entry>();
    const time = (iso?: string | null) => {
      const t = iso ? new Date(iso).getTime() : NaN;
      return Number.isFinite(t) ? t : 0;
    };
    const add = (jobId: string, entry: Omit<Entry, 'key' | 'onPress'>) => {
      if (entries.has(jobId)) return; // Sources are added richest first.
      entries.set(jobId, {
        ...entry,
        key: `job-${jobId}`,
        onPress: () => router.push({ pathname: '/chat/[id]', params: { id: jobId } }),
      });
    };
    const negotiationFor = (jobId: string) =>
      threads.find((t) => t.jobId === jobId && !t.isEnded) ?? threads.find((t) => t.jobId === jobId);

    const latestOffer = (thread?: ChatThread) =>
      [...(thread?.messages ?? [])].reverse().find((m) => m.priceOffer)?.priceOffer;
    const offerLine = (thread: ChatThread, offer: ServiceOffer): Pick<RowModel, 'snippet' | 'receipt'> => {
      const line = text.offerSnippet(`${offer.currency} ${offer.amount.toLocaleString()}`);
      if (offer.senderRole === thread.otherParticipantRole) return { snippet: line };
      return {
        snippet: text.youPrefix(line),
        receipt: time(thread.otherReadAt) >= time(offer.createdAt) ? 'seen' : 'sent',
      };
    };

    // A request sent again replaces the expired one: each job has one row, for its newest request.
    const requests = [...latestOffers(technicianOffers).values()]
      // `now` ticks; a request that came in since the last tick is compared with the real time.
      .map((offer) => ({ offer, state: offerState(offer, Math.max(now, Date.now())) }));
    const waiting = new Set(requests.filter((x) => x.state === 'waiting').map((x) => x.offer.job.id));

    // 1. Chat rooms, grouped by job: the current room speaks for the job.
    const roomsByJob = new Map<string, ChatRoomSummary[]>();
    for (const summary of rooms.summaries) {
      const list = roomsByJob.get(summary.room.jobId) ?? [];
      list.push(summary);
      roomsByJob.set(summary.room.jobId, list);
    }
    for (const [jobId, summaries] of roomsByJob) {
      const current = pickRoomForJob(summaries.map((x) => x.room), jobId);
      const summary = summaries.find((x) => x.room.id === current?.id) ?? summaries[0];
      const { room, lastMessage } = summary;
      // Asked again after leaving the job: the new request takes the row.
      if (waiting.has(jobId) && isRoomOver(room)) continue;
      // Someone can hire and work, so the side comes from this room's members,
      // not from the mode the app is in (the chat screen decides it the same way).
      const memberRole = room.members.find((member) => member.userId === account?.id)?.role;
      const roomAsTechnician = memberRole ? memberRole === 'TECHNICIAN' : isTechnician;
      const other = roomAsTechnician ? room.job.customer : room.job.technician;
      // Client: the technician left before a price was agreed and the job is open
      // again. The old room is history; the row points at choosing someone new.
      const needsTechnician =
        !roomAsTechnician &&
        room.job.status === 'OPEN' &&
        (room.status === 'DISABLED' || Boolean(room.assignment.endedAt));
      const name = needsTechnician
        ? text.chooseATechnician
        : other?.fullName?.trim() || (roomAsTechnician ? text.client : text.technician);
      const job = getJob(jobId);
      const avatarUri = !roomAsTechnician && !needsTechnician
        ? job?.technician?.avatarUrl || job?.technician?.photoUri || undefined
        : undefined;
      let snippet: string;
      let receipt: RowModel['receipt'];
      if (needsTechnician) {
        snippet = text.technicianLeftSnippet;
      } else if (lastMessage) {
        const mine = lastMessage.senderId === account?.id;
        const preview = describeChatMessage(lastMessage, roomAsTechnician ? 'TECHNICIAN' : 'CUSTOMER');
        snippet = mine ? text.youPrefix(preview) : preview;
        if (mine && !lastMessage.isTombstone && !lastMessage.isBlocked) {
          receipt = receiptOf(lastMessage);
        }
      } else {
        snippet = room.job.description ? text.jobPrefix(room.job.description) : text.sayHello;
      }
      const negotiation = negotiationFor(jobId);
      // A price offer newer than the last message is the last message.
      const newestOffer = needsTechnician ? undefined : latestOffer(negotiation);
      if (newestOffer && time(newestOffer.createdAt) > time(lastMessage?.createdAt)) {
        const line = offerLine(negotiation!, newestOffer);
        snippet = line.snippet;
        receipt = line.receipt;
      }
      const pendingOffer = negotiation?.messages.find((m) => m.priceOffer?.status === 'PENDING')?.priceOffer;
      const negotiationTag: RowModel['statusTag'] = negotiation?.agreedPrice
        ? { label: text.agreedTag(`RWF ${negotiation.agreedPrice.toLocaleString()}`), tone: 'muted' }
        : pendingOffer
          ? { label: text.offerTag(`RWF ${pendingOffer.amount.toLocaleString()}`), tone: 'warning' }
          : negotiation && !negotiation.isAccepted && !negotiation.isEnded
            ? { label: text.awaitingAcceptance, tone: 'warning' }
            : undefined;
      const dispute = getDisputeForJob(jobId);
      const statusTag =
        (dispute ? { label: text.disputeTag(dispute.status.replace('_', ' ')), tone: 'warning' as const } : undefined) ??
        (needsTechnician ? { label: text.needsTechnician, tone: 'warning' as const } : undefined) ??
        roomStatusTag[room.status] ??
        (room.assignment.endedAt ? { label: text.reassigned, tone: 'warning' as const } : undefined) ??
        (job?.type === 'SOS' ? { label: text.sosPriority, tone: 'sos' as const } : undefined) ??
        negotiationTag;
      const unread = summaries.reduce((sum, x) => sum + x.unreadCount, negotiation?.unreadCount ?? 0);
      const capped = summaries.some((x) => x.unreadCapped);
      const at = Math.max(...summaries.map((x) => time(x.activityAt)), time(negotiation?.lastMessageTime));
      add(jobId, {
        name,
        avatarUri,
        serviceName: room.job.service ?? undefined,
        snippet: truncate(snippet),
        timeLabel: chatTime(new Date(at).toISOString()),
        unreadLabel: unreadLabel(unread, capped),
        statusTag,
        receipt,
        stage:
          room.status === 'COMPLETED' || room.job.status === 'COMPLETED'
            ? 'completed'
            : !needsTechnician &&
                (room.status === 'DISABLED' || Boolean(room.assignment.endedAt) || room.job.status === 'CANCELLED')
              ? negotiation?.isExpired && room.job.status !== 'CANCELLED' ? 'expired' : 'cancelled'
              : 'active',
        at,
        pinned: false,
      });
    }

    // 2. Technicians: requests waiting for their answer (pinned on top, also while
    // they are hiring), then those that expired or were cancelled.
    for (const { offer, state } of requests) {
      if (state === 'waiting') {
        const msLeft = offer.expiresAt ? new Date(offer.expiresAt).getTime() - now : null;
        const minutesLeft = msLeft !== null ? Math.max(1, Math.ceil(msLeft / 60_000)) : null;
        const at = time(offer.offeredAt ?? offer.job.createdAt);
        add(offer.job.id, {
          name: offer.customer?.fullName?.trim() || text.newClient,
          avatarUri: offer.customer?.profilePictureUrl ?? undefined,
          serviceName: offer.job.service,
          snippet: truncate(text.requestPrefix(offer.job.description)),
          timeLabel: chatTime(new Date(at).toISOString()),
          unreadLabel: text.newBadge,
          statusTag: {
            label: minutesLeft ? text.respondWithinMinutes(minutesLeft) : text.awaitingYourReply,
            tone: 'warning',
          },
          stage: 'active',
          at,
          pinned: true,
        });
      } else if (isTechnician && (state === 'expired' || state === 'cancelled')) {
        const at = time(offer.respondedAt ?? offer.expiresAt ?? offer.offeredAt);
        if (at < now - CLOSED_REQUEST_DAYS * 86_400_000) continue;
        add(offer.job.id, {
          name: offer.customer?.fullName?.trim() || text.client,
          avatarUri: offer.customer?.profilePictureUrl ?? undefined,
          serviceName: offer.job.service,
          snippet: truncate(state === 'expired' ? text.requestExpired : text.requestCancelledTitle),
          timeLabel: chatTime(new Date(at).toISOString()),
          unreadLabel: null,
          statusTag: { label: state === 'expired' ? text.filterExpired : text.filterCancelled, tone: 'muted' },
          stage: state,
          at,
          pinned: false,
        });
      }
    }

    // 3. Price negotiations whose job has no chat room yet.
    for (const thread of threads) {
      if (!thread.jobId || entries.has(thread.jobId)) continue;
      const negotiation = negotiationFor(thread.jobId) ?? thread;
      const request = negotiation.messages.find((m) => m.serviceRequest)?.serviceRequest;
      const lastOffer = latestOffer(negotiation);
      let snippet = negotiation.lastMessage;
      if (negotiation.isEnded) snippet = text.requestClosed;
      else if (negotiation.agreedPrice) snippet = text.agreedPriceSnippet(`RWF ${negotiation.agreedPrice.toLocaleString()}`);
      else if (lastOffer?.status === 'PENDING') snippet = offerLine(negotiation, lastOffer).snippet;
      const at = time(negotiation.lastMessageTime);
      add(thread.jobId, {
        name: negotiation.otherParticipantName || text.specialist,
        avatarUri: negotiation.otherParticipantAvatarUrl,
        serviceName: request?.serviceName,
        snippet: truncate(snippet || text.negotiationStarted),
        timeLabel: chatTime(new Date(at).toISOString()),
        unreadLabel: unreadLabel(negotiation.unreadCount ?? 0, false),
        statusTag: negotiation.isEnded ? { label: text.closed, tone: 'muted' } : { label: text.pricing, tone: 'warning' },
        stage: negotiation.isExpired ? 'expired' : negotiation.isEnded ? 'cancelled' : 'active',
        at,
        pinned: false,
      });
    }

    // 4. Clients: paid requests that are routed but not accepted yet.
    if (!isTechnician) {
      const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      for (const job of jobs) {
        if (!UUID.test(job.id) || job.bookingFee?.status !== 'PAID') continue;
        if (job.status !== 'OFFERED' && job.status !== 'REQUESTED') continue;
        const delivered = job.status === 'OFFERED';
        const at = time(job.statusSince || job.createdAt);
        add(job.id, {
          name: job.routedTechnician?.name || job.technician?.name || text.serviceRequestNamed(job.service),
          avatarUri: job.routedTechnician?.avatarUrl ?? job.technician?.avatarUrl,
          serviceName: job.service,
          snippet: delivered
            ? text.requestDeliveredSnippet
            : job.routedTechnician
              ? text.declinedOrTimedOutSnippet
              : text.notSentYetSnippet,
          timeLabel: chatTime(new Date(at).toISOString()),
          unreadLabel: null,
          statusTag: delivered ? { label: text.awaitingReply, tone: 'warning' } : { label: text.actionNeeded, tone: 'sos' },
          stage: 'active',
          at,
          pinned: false,
        });
      }
    }

    return [...entries.values()]
      .sort((x, y) => Number(y.pinned) - Number(x.pinned) || y.at - x.at || x.key.localeCompare(y.key))
      .map(({ at: _at, pinned: _pinned, ...row }) => row);
  }, [rooms.summaries, threads, technicianOffers, jobs, isTechnician, now, getJob, account?.id, router, t, language]);

  const inFilter = (row: RowModel, value: ChatFilter) =>
    value === 'all' || (value === 'unread' ? row.unreadLabel !== null : row.stage === value);
  const shownRows = rows.filter((row) => inFilter(row, filter));
  const filters: { value: ChatFilter; label: string }[] = [
    { value: 'all', label: t.chat.filterAll },
    { value: 'unread', label: t.chat.filterUnread },
    { value: 'active', label: t.chat.filterActive },
    { value: 'completed', label: t.chat.filterCompleted },
    { value: 'expired', label: t.chat.filterExpired },
    { value: 'cancelled', label: t.chat.filterCancelled },
  ];

  const onRefresh = () => {
    void rooms.refresh();
    void refreshConversations();
    if (isTechnician) void refreshJobs();
  };

  const tagColors = (tone: 'muted' | 'warning' | 'sos') =>
    tone === 'sos'
      ? { bg: 'rgba(239, 68, 68, 0.08)', border: 'rgba(239, 68, 68, 0.25)', fg: '#ef4444' }
      : tone === 'warning'
        ? { bg: colors.warning + '14', border: colors.warning + '40', fg: colors.warning }
        : { bg: colors.muted + '40', border: colors.border, fg: colors.mutedForeground };

  const renderRow = (row: RowModel) => (
    <Pressable
      key={row.key}
      onPress={row.onPress}
      testID={row.key}
      style={({ pressed }) => [
        styles.threadCard,
        { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <View style={styles.avatarWrap}>
        <ProfileAvatar uri={row.avatarUri} name={row.name} size={48} testID={`avatar-${row.key}`} />
        {row.serviceName ? (
          <View style={[styles.avatarServiceBadge, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <MaterialCommunityIcons name={getServiceIcon(row.serviceName) as any} size={11} color={colors.primary} />
          </View>
        ) : null}
      </View>
      <View style={styles.cardContent}>
        <View style={styles.nameRow}>
          <Text style={[styles.previewName, { color: colors.foreground }]} numberOfLines={1}>{row.name}</Text>
        </View>
        <View style={styles.snippetRow}>
        {row.receipt ? (
          <MessageTicks state={row.receipt} color={colors.mutedForeground} testID={`receipt-${row.receipt}-${row.key}`} />
        ) : null}
        <Text
          numberOfLines={1}
          style={[
            styles.previewSnippet,
            {
              color: row.unreadLabel ? colors.foreground : colors.mutedForeground,
              fontFamily: row.unreadLabel ? 'Inter_600SemiBold' : 'Inter_400Regular',
            },
          ]}
        >
          {row.snippet}
        </Text>
        </View>
        {/* Service, then status: the status drops to the next line when both do not fit. */}
        {row.serviceName || row.statusTag ? (
          <View style={styles.tagRow}>
            {row.serviceName ? (
              <View style={[styles.serviceTag, { backgroundColor: colors.secondary }]}>
                <Text style={[styles.serviceTagText, { color: colors.primary }]} numberOfLines={1}>{row.serviceName}</Text>
              </View>
            ) : null}
            {row.statusTag ? (() => {
              const c = tagColors(row.statusTag.tone);
              return (
                <View style={[styles.statusTag, { backgroundColor: c.bg, borderColor: c.border }]}>
                  <Text style={[styles.statusTagText, { color: c.fg }]} numberOfLines={1}>{row.statusTag.label}</Text>
                </View>
              );
            })() : null}
          </View>
        ) : null}
      </View>
      <View style={styles.metaCol}>
        <Text style={[styles.previewTime, { color: colors.mutedForeground }]}>{row.timeLabel}</Text>
        {row.unreadLabel ? (
          <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]} testID={`unread-badge-${row.key}`}>
            <Text style={[styles.unreadBadgeText, { color: colors.primaryForeground }]}>{row.unreadLabel}</Text>
          </View>
        ) : (
          <View style={styles.metaSpacer} />
        )}
      </View>
    </Pressable>
  );

  const nothingYet = !rooms.isLoading && rows.length === 0;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppHeader />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: Platform.OS === 'web' ? 24 : 16, paddingBottom: bottomPadding + 20 },
        ]}
        refreshControl={
          <RefreshControl refreshing={rooms.isRefreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
      >
        <PageHeading
          eyebrow={t.messagesEyebrow}
          title={t.chatsTitle}
          subtitle={isTechnician ? t.chatsSubtitleWorker : t.chatsSubtitleClient}
        />

        {rooms.socketStatus === 'disconnected' && !rooms.isLoading ? (
          <View style={[styles.inlineBanner, { backgroundColor: colors.warning + '14', borderColor: colors.warning + '40' }]}>
            <Ionicons name="cloud-offline-outline" size={14} color={colors.warning} />
            <Text style={[styles.inlineBannerText, { color: colors.foreground }]}>
              {t.liveUpdatesPaused}
            </Text>
          </View>
        ) : null}

        {rooms.error && !rooms.summaries.length ? (
          <View style={[styles.emptyContainer, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <Ionicons name="alert-circle-outline" size={28} color={colors.destructive} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t.couldntLoadChats}</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>{rooms.error}</Text>
            <Pressable onPress={onRefresh} style={[styles.retryBtn, { borderColor: colors.primary }]}>
              <Text style={[styles.retryText, { color: colors.primary }]}>{t.tryAgain}</Text>
            </Pressable>
          </View>
        ) : null}

        {rooms.isLoading ? (
          <SkeletonRows count={5} label={t.chat.loadingYourChats} testID="chats-loading" />
        ) : null}

        {rows.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterBar}
            contentContainerStyle={styles.filterRow}
            accessibilityRole="tablist"
          >
            {filters.map(({ value, label }) => {
              const selected = value === filter;
              const count = value === 'all' ? 0 : rows.filter((row) => inFilter(row, value)).length;
              return (
                <Pressable
                  key={value}
                  onPress={() => setFilter(value)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  testID={`chat-filter-${value}`}
                  style={[
                    styles.filterChip,
                    { backgroundColor: selected ? colors.primary : colors.card, borderColor: selected ? colors.primary : colors.border },
                  ]}
                >
                  <Text style={[styles.filterText, { color: selected ? colors.primaryForeground : colors.foreground }]}>
                    {count ? `${label} ${count}` : label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
        {shownRows.length > 0 ? <View style={styles.listWrap}>{shownRows.map(renderRow)}</View> : null}
        {rows.length > 0 && !shownRows.length ? (
          <View style={[styles.emptyContainer, { borderColor: colors.border, backgroundColor: colors.card }]} testID="chat-filter-empty">
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t.chat.nothingInFilter}</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>{t.chat.nothingInFilterText}</Text>
            <Pressable onPress={() => setFilter('all')} style={[styles.retryBtn, { borderColor: colors.primary }]}>
              <Text style={[styles.retryText, { color: colors.primary }]}>{t.chat.showAllChats}</Text>
            </Pressable>
          </View>
        ) : null}
        {negotiationError && !threads.length ? (
          <Text style={[styles.sectionError, { color: colors.mutedForeground }]}>
            {t.chat.negotiationsUnavailable(negotiationError)}
          </Text>
        ) : null}

        {nothingYet && !rooms.error ? (
          <View style={[styles.emptyContainer, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <View style={[styles.emptyIconWrap, { backgroundColor: colors.secondary }]}>
              <Ionicons name="chatbubbles-outline" size={32} color={colors.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t.noConversationsYet}</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>
              {isTechnician ? t.noConversationsWorker : t.noConversationsClient}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 20 },
  loadingWrap: { paddingVertical: 32, alignItems: 'center' },
  inlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 12,
  },
  inlineBannerText: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  sectionTitle: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 20,
  },
  sectionError: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 12 },
  emptyContainer: { borderWidth: 1, borderRadius: 16, padding: 24, alignItems: 'center', marginTop: 24 },
  emptyIconWrap: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  emptyTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 16, marginBottom: 6, marginTop: 6 },
  emptySubtitle: { fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center', lineHeight: 18 },
  retryBtn: { marginTop: 12, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 6 },
  retryText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  listWrap: { gap: 10, marginTop: 10 },
  threadCard: { flexDirection: 'row', alignItems: 'center', padding: 14, borderRadius: 16, borderWidth: 1 },
  avatarWrap: { position: 'relative' },
  avatarServiceBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardContent: { flex: 1, marginLeft: 12, justifyContent: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  previewName: { fontFamily: 'Inter_600SemiBold', fontSize: 15, flexShrink: 1 },
  serviceTag: { paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, maxWidth: '100%' },
  serviceTagText: { fontFamily: 'Inter_600SemiBold', fontSize: 10.5 },
  snippetRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  previewSnippet: { fontSize: 13, lineHeight: 18, flexShrink: 1 },
  filterBar: { marginTop: 12, marginHorizontal: -20, flexGrow: 0 },
  filterRow: { gap: 8, paddingHorizontal: 20 },
  filterChip: { minHeight: 36, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, justifyContent: 'center' },
  filterText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 5 },
  statusTag: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1.5, maxWidth: '100%' },
  statusTagText: { fontFamily: 'Inter_600SemiBold', fontSize: 10, letterSpacing: 0.4 },
  metaCol: { alignItems: 'flex-end', justifyContent: 'space-between', alignSelf: 'stretch', marginLeft: 10, paddingVertical: 2 },
  previewTime: { fontFamily: 'Inter_400Regular', fontSize: 12 },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  unreadBadgeText: { fontFamily: 'Inter_600SemiBold', fontSize: 11, textAlign: 'center' },
  metaSpacer: { height: 20, marginTop: 4 },
});
