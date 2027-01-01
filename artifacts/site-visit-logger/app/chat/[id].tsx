import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { previousIsBookingStep } from '@/lib/checkout-nav';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useColors } from '@/hooks/useColors';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { localeTag, tr } from '@/i18n';
import { useChat } from '@/context/ChatContext';
import { useFundi } from '@/context/FundiContext';
import { useWork } from '@/context/WorkContext';
import { useChatRoom, type ChatTimelineMessage } from '@/hooks/useChatRoom';
import { useJobWorkspace } from '@/hooks/useJobWorkspace';
import { onChatEvent } from '@/lib/chat-socket';
import {
  CHAT_TEXT_MAX_LENGTH,
  chatNoteText,
  describeChatMessage,
  receiptOf,
  type BackendChatRoom,
  type ChatContactPayload,
  type ChatLocationPayload,
} from '@/lib/chat-rooms-api';
import { googleMapsUrl } from '@/lib/location';
import { pickContact } from '@/lib/pick-contact';
import { useProfile } from '@/context/ProfileContext';
import { AttachSheet, type AttachKind } from '@/components/chat/AttachSheet';
import { MessageMenu, type MessageMenuAction } from '@/components/chat/MessageMenu';
import { ContactCard, LocationCard, QuotedMessage, ReactionChips, VideoCard } from '@/components/chat/MessageParts';
import { MessageTicks } from '@/components/chat/MessageTicks';
import { ShareLocationSheet } from '@/components/chat/ShareLocationSheet';
import type { ConversationMessageItem, PriceOfferItem } from '@/lib/conversations-api';
import { deriveLifecycle, offersRemaining, type LifecycleAction } from '@/lib/job-lifecycle';
import { getServiceIcon } from '@/lib/categories-api';
import { fetchPublicTechnicianById } from '@/lib/technicians-api';
import type { MarketplaceTechnician } from '@/constants/technicians';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { JobProgressStepper, ProgressToggle } from '@/components/chat/JobProgressStepper';
import { useDisputes } from '@/context/DisputeContext';
import { ReportDisputeModal } from '@/components/dispute/ReportDisputeModal';
import { DisputeDetailsModal } from '@/components/dispute/DisputeDetailsModal';
import { NextStepPrompt, type PromptChoice } from '@/components/chat/NextStepPrompt';
import { OfferCard } from '@/components/chat/OfferCard';
import { OfferSheet, ReasonSheet } from '@/components/chat/ChatSheets';
import { RequestCard, buildRequestSummary } from '@/components/chat/RequestCard';
import { IncomingRequestIntro, buildOfferSummary, formatCountdown, useSecondsLeft } from '@/components/chat/IncomingRequestView';
import { formatWait, useSecondsUntil } from '@/hooks/useCountdown';
import { ActionDialog, type DialogRequest } from '@/components/ui/ActionDialog';
import { markJobSeen } from '@/hooks/useJobUpdates';
import { CameraPermissionError, pickChatMedia, type ChatPick } from '@/lib/media-source';
import { RatingBar, RatingSheet } from '@/components/chat/RatingPanel';
import { fetchJobRating, submitJobRating, type JobRatingState } from '@/lib/ratings-api';
import { retryJobDispatch, type TechnicianOfferItem } from '@/lib/jobs-api';
import { useRequestMediaUri } from '@/hooks/useRequestMediaUri';
import { SkeletonChat } from '@/components/ui/Skeleton';
import {
  MicrophoneButton,
  VoiceNotePlayer,
  VoiceRecorderBar,
  type RecordingMode,
  type VoiceRecorderHandle,
} from '@/components/chat/VoiceNotes';
import { vibrate } from '@/lib/haptics';
import { KeyboardSpace } from '@/components/ui/Keyboard';
import { SwipeToReply } from '@/components/chat/SwipeToReply';
import { setOpenChat } from '@/lib/open-chat';
import { isRoomOver, offerForIds, offerState } from '@/lib/job-offers';

type DialogButton = { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void; afterClose?: boolean };

/**
 * Unified job chat: messages (`/chat/rooms` + the `/chat` socket) and the
 * structured price negotiation (`/conversations`) in one stream, with the
 * service request card pinned at the start, a role-aware progress stepper
 * (Technician Found → Price Agreed → Job Start → Job End) and pre-agreement
 * pull-out.
 *
 * Each job has exactly one chat, opened as `/chat/<jobId>`. Older links with a
 * chat room id or negotiation id still resolve to the same job's chat.
 *
 * Access rules: clients can only message or negotiate once the job's booking
 * fee is paid; technicians can as soon as they are assigned. Before the price
 * is agreed either side can pull out; afterwards the client may cancel the job
 * and the technician may request a cancellation for admin review.
 */

type TimelineItem =
  | { kind: 'chat'; key: string; at: string; message: ChatTimelineMessage }
  | { kind: 'conv'; key: string; at: string; message: ConversationMessageItem };

type ReasonFlow = 'pull-out' | 'decline-request' | 'cancel-open-job' | 'restricted' | 'deny-offer' | 'hold';

type ChatTexts = ReturnType<typeof useLanguage>['t']['chat'];

function formatTime(iso: string, locale?: string) {
  return new Date(iso).toLocaleTimeString(locale ?? [], { hour: '2-digit', minute: '2-digit' });
}

function dateLabel(iso: string, text: ChatTexts, locale: string): string {
  const date = new Date(iso);
  const now = new Date();
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return text.today;
  if (date.toDateString() === yesterday.toDateString()) return text.yesterday;
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
}

function formatBytes(bytes: number | null) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Why the room is read-only for messages, or null when it accepts them. */
function roomLockReason(room: BackendChatRoom | null, isTechnician: boolean, text: ChatTexts): string | null {
  if (!room) return null;
  if (room.currentMember?.blockedAt) return text.lockBlocked;
  if (room.status === 'COMPLETED') return text.lockCompleted;
  if (room.status === 'DISABLED') {
    return room.disabledReason ? text.lockClosedReason(room.disabledReason) : text.lockClosed;
  }
  if (room.assignment.endedAt) {
    return isTechnician ? text.lockNoLongerAssignedYou : text.lockNoLongerAssignedTechnician;
  }
  return null;
}

/** One line of text at 14/20 plus vertical padding: the same height as the composer buttons. */
const INPUT_MIN_HEIGHT = 42;
/** Jobs whose rating sheet already opened by itself during this app session. */
const promptedRatings = new Set<string>();
const INPUT_MAX_HEIGHT = 120;

/** Answering an offer has its own three choices; every other step is one button. */
type SingleStep = Exclude<LifecycleAction, { kind: 'respond-offer' }>;

function actionLabelFor(action: SingleStep, workStatus: string, text: ChatTexts): string {
  const actionLabel: Record<Exclude<SingleStep['kind'], 'work-step'>, string> = {
    'accept-request': text.acceptRequest,
    'make-offer': text.actionProposePrice,
    'confirm-cooperation': text.confirmAndStart,
    'finish-job': text.markFinished,
    'confirm-completion': text.confirmDone,
  };
  /** The technician's next work step, by the status it moves to. */
  const workStepLabel: Record<Extract<LifecycleAction, { kind: 'work-step' }>['next'], string> = {
    HEADING_TO_LOCATION: text.onMyWay,
    ARRIVED: text.iveArrived,
    IN_PROGRESS: text.startWork,
  };
  if (action.kind !== 'work-step') return actionLabel[action.kind];
  // From on hold, the same step reads as resuming.
  return workStatus === 'ON_HOLD' ? text.resumeWork : workStepLabel[action.next];
}

function ChatPhoto({ uri, onPress, onLongPress }: { uri: string; onPress: (uri: string) => void; onLongPress: () => void }) {
  const resolvedUri = useRequestMediaUri(uri);
  return (
    <Pressable onPress={() => resolvedUri && onPress(resolvedUri)} onLongPress={onLongPress} delayLongPress={350} disabled={!resolvedUri}>
      {resolvedUri ? (
        <Image source={{ uri: resolvedUri }} style={styles.chatPhoto} resizeMode="cover" />
      ) : (
        <View style={[styles.chatPhoto, styles.chatPhotoLoading]}>
          <ActivityIndicator size="small" />
        </View>
      )}
    </Pressable>
  );
}

export default function JobChatScreen() {
  const colors = useColors();
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { account } = useAuth();
  const { getJob, proposeTechnicianToJob } = useFundi();
  const { threads, markThreadAsRead } = useChat();
  const { profile } = useProfile();
  const { technicianOffers, acceptOffer: acceptTechnicianOffer, offersLoaded, rejectOffer, refreshJobs, actingAsTechnician } = useWork();
  const { id: routeId, requestId, firstMessage, technicianId: technicianParam, proposalError, rate, fromCheckout } = useLocalSearchParams<{
    id?: string;
    /** Opens the rating sheet straight away (from a completed job elsewhere in the app). */
    rate?: string;
    requestId?: string;
    firstMessage?: string;
    /** Technician profile the client routed this request to (before assignment). */
    technicianId?: string;
    /** Set when routing the request to the technician failed at submission. */
    proposalError?: string;
    /** 'true' when opened right after paying or sending a request (see openPaidChat). */
    fromCheckout?: string;
  }>();
  // A negotiation id in the route resolves to its job.
  const routeThread = useMemo(() => threads.find((t) => t.id === routeId), [threads, routeId]);
  const jobHint = requestId || routeThread?.jobId || undefined;

  const chat = useChatRoom(routeId, jobHint);
  const { room } = chat;
  // A technician can also hire, so the side comes from this chat: the room's member list,
  // then the negotiation or a request sent to them, and only otherwise from the current mode.
  const requestOffer = useMemo(
    () => offerForIds(technicianOffers, [routeId, requestId, room?.jobId]),
    [technicianOffers, routeId, requestId, room?.jobId],
  );
  const roomSide = room?.members.find((member) => member.userId === account?.id)?.role;
  const isTechnician = roomSide
    ? roomSide === 'TECHNICIAN'
    : routeThread
      ? routeThread.otherParticipantRole === 'client'
      : Boolean(requestOffer) || actingAsTechnician;
  const viewerSide = isTechnician ? 'TECHNICIAN' : 'CUSTOMER';
  const roomSettled = chat.resolution === 'found' || chat.resolution === 'not-found';
  // Once known, the job stays fixed for this screen so later data never swaps the chat underneath.
  const pinnedJob = useRef<{ route?: string; jobId?: string }>({});
  if (pinnedJob.current.route !== routeId) pinnedJob.current = { route: routeId };
  const resolvedJobId =
    room?.jobId ?? jobHint ?? (chat.resolution === 'not-found' && !routeThread ? routeId : undefined);
  if (resolvedJobId && !pinnedJob.current.jobId) pinnedJob.current.jobId = resolvedJobId;
  const jobId = pinnedJob.current.jobId ?? resolvedJobId;
  // Whatever happened while this chat was open has been seen: no "Updated" mark in the lists.
  useFocusEffect(
    useCallback(() => {
      if (!jobId) return;
      markJobSeen(jobId);
      return () => markJobSeen(jobId);
    }, [jobId]),
  );
  // Messages for the chat on screen are not announced or counted.
  const shownRoomId = chat.room?.id;
  useFocusEffect(
    useCallback(() => setOpenChat([routeId, jobId, shownRoomId]), [routeId, jobId, shownRoomId]),
  );

  // A technician opening a request that was routed to them but not answered yet.
  // They may have left this job before: the closed room is history above the new request.
  const roomIsLive = Boolean(room && !isRoomOver(room));
  const offerSecondsLeft = useSecondsLeft(requestOffer?.status === 'OFFERED' ? requestOffer.expiresAt : undefined);
  const requestState = isTechnician && !roomIsLive && requestOffer ? offerState(requestOffer) : undefined;
  const incomingOffer = requestState === 'waiting' ? requestOffer : undefined;

  // After accepting, the request stays on screen in the same layout until the chat room loads.
  const [acceptedOffer, setAcceptedOffer] = useState<TechnicianOfferItem | null>(null);
  const [acceptingOffer, setAcceptingOffer] = useState(false);
  const [decliningOffer, setDecliningOffer] = useState(false);
  const pendingOffer: TechnicianOfferItem | undefined = roomIsLive ? undefined : incomingOffer ?? acceptedOffer ?? undefined;
  // The chat opened: leaving the job later must not bring the accepted request back.
  useEffect(() => {
    if (roomIsLive) setAcceptedOffer(null);
  }, [roomIsLive]);
  /** The request can no longer be answered; sent again, it opens here in its place. */
  const closedRequest =
    !room && !pendingOffer && !acceptingOffer &&
    (requestState === 'expired' || requestState === 'cancelled' || requestState === 'declined')
      ? requestState
      : undefined;
  const requestLapsed = requestState === 'expired' && requestOffer?.status === 'OFFERED';
  useEffect(() => {
    if (requestLapsed) void refreshJobs();
  }, [requestLapsed, refreshJobs]);

  const workspace = useJobWorkspace({
    // Unassigned technicians cannot read the job yet; the offer carries the request instead.
    jobId: roomSettled && !pendingOffer && !closedRequest ? jobId : undefined,
    conversationId: routeThread?.id,
    roomId: room?.id,
    active: true,
    asTechnician: isTechnician,
  });
  const { job, conversation } = workspace;

  // Offers on screen are seen: no longer counted here, and the other side sees it.
  const conversationId = conversation?.id;
  const hasUnseenOffers = Boolean(conversation?.unreadCount);
  const newestEntryId = conversation?.messages[conversation.messages.length - 1]?.id;
  useFocusEffect(
    useCallback(() => {
      if (!conversationId || !hasUnseenOffers) return;
      markThreadAsRead(conversationId).catch(() => undefined);
      // A newer offer has to be marked again.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [conversationId, hasUnseenOffers, newestEntryId, markThreadAsRead]),
  );
  /** When the other side last looked at the offers. */
  const offersSeenAt = Date.parse((isTechnician ? conversation?.customerReadAt : conversation?.technicianReadAt) ?? '');

  // Client: after either side pulls out before a price is agreed, the job is open
  // again with nobody assigned. The old chat room stays as read-only history, but
  // the screen works as if there were no room, so the client can send the same
  // paid request to another technician.
  const releasedFromRoom = !isTechnician && Boolean(room) && job?.status === 'OPEN' && !job.currentTechnician;
  const liveRoom = releasedFromRoom ? null : room;

  // Job events from the chat socket (progress, pull-out, cancel) trigger an immediate resync.
  useEffect(() => {
    if (!room) return;
    return onChatEvent('chat:job:updated', (payload: { id?: string }) => {
      if (!payload?.id || payload.id === room.jobId) void workspace.refresh();
    });
  }, [room, workspace.refresh]);

  // Client: who the request was routed to, shown until a technician is assigned.
  // The backend reports who an open request is routed to (or who last let it go).
  const routing = !isTechnician && !liveRoom ? job?.activeOffer ?? job?.lastOffer ?? null : null;
  const proposedTechnicianId =
    !isTechnician && !liveRoom
      ? routing?.technicianId || (releasedFromRoom ? undefined : technicianParam || getJob(jobId ?? '')?.technician?.id)
      : undefined;
  const [proposedTechnician, setProposedTechnician] = useState<MarketplaceTechnician | null>(null);
  useEffect(() => {
    if (!proposedTechnicianId) return;
    let cancelled = false;
    fetchPublicTechnicianById(proposedTechnicianId)
      .then((tech) => {
        if (!cancelled) setProposedTechnician(tech);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [proposedTechnicianId]);

  const lifecycle = useMemo(() => {
    const derived = deriveLifecycle({ role: isTechnician ? 'technician' : 'client', job, room: liveRoom, conversation });
    if (!pendingOffer) return derived;
    // A request routed to this technician and not answered yet (or just accepted).
    const countdown = formatCountdown(offerSecondsLeft);
    return {
      ...derived,
      action: acceptedOffer ? null : ({ kind: 'accept-request' } as const),
      cancellation: 'none' as const,
      headline: acceptedOffer
        ? t.chat.requestAcceptedOpening
        : countdown
          ? t.chat.newRequestAcceptWithin(countdown)
          : t.chat.newRequestAccept,
    };
  }, [isTechnician, job, liveRoom, conversation, pendingOffer, acceptedOffer, offerSecondsLeft, t]);

  const localJob = jobId ? getJob(jobId) : undefined;
  const cachedFeePaid = localJob?.bookingFee?.status === 'PAID';
  const feeStatus: 'PAID' | 'UNPAID' | 'checking' | 'unknown' = isTechnician || cachedFeePaid
    ? 'PAID'
    : job
      ? job.bookingPayment ? 'PAID' : 'UNPAID'
      : workspace.isLoading
        ? 'checking'
        : 'unknown';
  const feeBlocksClient = !isTechnician && feeStatus !== 'PAID';

  // After a pull-out the old room's "closed" notice no longer applies: the request is moving on.
  const lockReason = releasedFromRoom || pendingOffer ? null : roomLockReason(room, isTechnician, t.chat);
  const canMessage = Boolean(room && chat.canWrite && !feeBlocksClient);
  const canNegotiate = lifecycle.canNegotiate && !feeBlocksClient;
  const remainingOffers = offersRemaining(conversation, viewerSide);

  const [draft, setDraft] = useState('');
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [autoRouting, setAutoRouting] = useState(false);
  const [offerSheet, setOfferSheet] = useState<{ mode: 'offer' | 'counter'; reference?: PriceOfferItem } | null>(null);
  const [reasonFlow, setReasonFlow] = useState<{ flow: ReasonFlow; offer?: PriceOfferItem } | null>(null);
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const { getDisputeForJob } = useDisputes();
  const chatDispute = jobId ? getDisputeForJob(jobId) : undefined;
  const [showDisputeReport, setShowDisputeReport] = useState(false);
  const [showDisputeDetails, setShowDisputeDetails] = useState(false);

  // ── Rating: the client rates the technician once the job is complete ────
  const canRate = !isTechnician && job?.status === 'COMPLETED' && Boolean(jobId);
  const [ratingState, setRatingState] = useState<JobRatingState | null>(null);
  const [ratingLoading, setRatingLoading] = useState(false);
  const [ratingSheet, setRatingSheet] = useState<{ initialScore?: number } | null>(null);
  const ratingPrompted = useRef(false);
  useEffect(() => {
    if (!canRate || !jobId) return;
    let cancelled = false;
    setRatingLoading(true);
    fetchJobRating(jobId)
      .then((state) => {
        if (cancelled) return;
        setRatingState(state);
        // Ask once, right after the job is done; afterwards the bar at the bottom stays.
        if (!ratingPrompted.current && !state.rating) {
          ratingPrompted.current = true;
          if (rate === '1' || !promptedRatings.has(jobId)) {
            promptedRatings.add(jobId);
            setRatingSheet({});
          }
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setRatingLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canRate, jobId, rate]);
  /** Whether the progress tracker is dropped down from the header. */
  const [progressOpen, setProgressOpen] = useState(false);
  /** Composer height: one line, growing with the text up to five lines. */
  const [inputHeight, setInputHeight] = useState(INPUT_MIN_HEIGHT);
  /** Same shape as `Alert.alert`, drawn in-app so it also works on web. */
  const showDialog = useCallback((title: string, message?: string, buttons?: DialogButton[]) => {
    setDialog({
      title,
      message,
      actions: (buttons ?? [{ text: tr().chat.ok, style: 'cancel' }]).map((b) => ({ label: b.text, style: b.style, onPress: b.onPress, afterClose: b.afterClose })),
    });
  }, []);

  // ── Back navigation ─────────────────────────────────────────────────────
  // Arriving from payment, back opens the chat list: the booking screens are
  // done and must not be reopened. From anywhere else (activity, notifications,
  // a profile) back returns to where the client came from.
  const cameFromCheckout = fromCheckout === 'true';
  const goToList = useCallback(() => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate('/(tabs)/chat');
  }, [router]);
  // Back never lands on a booking screen (payment, phone code, choosing a
  // technician): a chat reached from one of them goes home instead.
  const navigation = useNavigation();
  const goHome = useCallback(() => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate('/(tabs)');
  }, [router]);
  const goBack = useCallback(() => {
    if (cameFromCheckout || previousIsBookingStep(navigation)) goHome();
    else if (router.canGoBack()) router.back();
    else goToList();
  }, [cameFromCheckout, goHome, goToList, navigation, router]);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => sub.remove();
  }, [goBack]);

  // ── Participants ────────────────────────────────────────────────────────
  const otherParty = isTechnician
    ? room?.job.customer ?? conversation?.customer ?? null
    : releasedFromRoom
      ? null
      : room?.job.technician ?? conversation?.technician ?? null;
  const otherName =
    (releasedFromRoom && !job?.activeOffer ? t.chat.chooseATechnician : undefined) ||
    otherParty?.fullName ||
    (pendingOffer ? pendingOffer.customer?.fullName?.trim() : undefined) ||
    (!isTechnician
      ? job?.currentTechnician?.fullName || proposedTechnician?.name || routing?.technicianName || localJob?.technician?.name
      : undefined) ||
    (isTechnician ? t.chat.client : t.chat.technician);
  const otherAvatar = pendingOffer
    ? pendingOffer.customer?.profilePictureUrl ?? undefined
    : !isTechnician
    ? job?.currentTechnician?.profile?.profilePictureUrl ||
      (releasedFromRoom && !job?.activeOffer
        ? undefined
        : !liveRoom
          ? proposedTechnician?.avatarUrl || routing?.technicianProfilePictureUrl
          : undefined) ||
      localJob?.technician?.avatarUrl ||
      localJob?.technician?.photoUri ||
      undefined
    : undefined;
  /** Their picture on voice notes; a client's comes with the negotiation. */
  const otherPhoto = otherAvatar ?? (isTechnician ? conversation?.customer?.profilePictureUrl : conversation?.technician?.profilePictureUrl);
  /** Technician profile to open from the header (clients only). */
  const technicianProfileId = !isTechnician ? job?.currentTechnician?.id ?? proposedTechnician?.id : undefined;
  const otherPhone = isTechnician
    ? conversation?.customer?.phoneNumber
    : conversation?.technician?.phoneNumber ?? localJob?.technician?.phone;
  const nameForSide = (side: string) =>
    side === 'TECHNICIAN'
      ? room?.job.technician?.fullName ?? conversation?.technician?.fullName ?? t.chat.technician
      : room?.job.customer?.fullName ?? conversation?.customer?.fullName ?? t.chat.client;

  const summary = useMemo(
    () =>
      pendingOffer
        ? buildOfferSummary(pendingOffer)
        : jobId
          ? buildRequestSummary(jobId, job, conversation, room)
          : null,
    [pendingOffer, jobId, job, conversation, room, t],
  );

  // ── Merged timeline (newest first for the inverted list) ────────────────
  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = chat.messages.map((message) => ({
      kind: 'chat',
      key: `chat-${message.id}`,
      at: message.createdAt,
      message,
    }));
    // While older chat pages are unloaded, hide negotiation entries older than them to keep order honest.
    const oldestLoaded = chat.hasOlder && chat.messages[0] ? new Date(chat.messages[0].createdAt).getTime() : 0;
    for (const message of conversation?.messages ?? []) {
      if (message.type === 'SERVICE_REQUEST') continue;
      if (new Date(message.createdAt).getTime() < oldestLoaded) continue;
      items.push({ kind: 'conv', key: `conv-${message.id}`, at: message.createdAt, message });
    }
    return items.sort((a, b) => {
      const diff = new Date(b.at).getTime() - new Date(a.at).getTime();
      if (diff !== 0) return diff;
      // Keep optimistic (unsent) chat messages newest.
      const aPending = a.kind === 'chat' && a.message.delivery ? 1 : 0;
      const bPending = b.kind === 'chat' && b.message.delivery ? 1 : 0;
      return bPending - aPending;
    });
  }, [chat.messages, chat.hasOlder, conversation?.messages]);

  // ── Actions ─────────────────────────────────────────────────────────────
  const fail = (title: string) => (err: unknown) =>
    showDialog(title, err instanceof Error ? err.message : t.chat.pleaseTryAgain);

  /** The sent message being corrected; what was being typed comes back afterwards. */
  const [editing, setEditing] = useState<{ id: string; text: string; draftBefore: string } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  /** The message being answered. */
  const [replyingTo, setReplyingTo] = useState<ChatTimelineMessage | null>(null);
  const inputRef = useRef<TextInputInstance>(null);
  /** Gives the answered message to what is sent now, and closes the bar. */
  const takeReply = () => {
    setReplyingTo(null);
    return replyingTo ?? undefined;
  };
  const startReply = (message: ChatTimelineMessage) => {
    if (editing) stopEditing();
    setReplyingTo(message);
    inputRef.current?.focus();
  };
  const startEditing = (message: ChatTimelineMessage) => {
    setReplyingTo(null);
    const text = message.text ?? '';
    setEditing({ id: message.id, text, draftBefore: editing ? editing.draftBefore : draft });
    setDraft(text);
  };
  const stopEditing = () => {
    setDraft(editing?.draftBefore ?? '');
    setEditing(null);
  };

  // Holding a message opens its menu.
  const [menuFor, setMenuFor] = useState<ChatTimelineMessage | null>(null);
  const openMenu = (message: ChatTimelineMessage) => {
    if (message.delivery) return;
    void vibrate('medium');
    setMenuFor(message);
  };
  /** What copying a message gives; null when it holds nothing to copy. */
  const copyText = (message: ChatTimelineMessage): string | null => {
    if (message.isTombstone || message.isBlocked) return null;
    if (message.type === 'LOCATION') {
      const place = message.payload as ChatLocationPayload | null | undefined;
      return place ? [place.name, place.address, googleMapsUrl(place)].filter(Boolean).join('\n') : null;
    }
    return ['TEXT', 'CONTACT'].includes(message.type) ? message.text : null;
  };
  const confirmDelete = (message: ChatTimelineMessage) => {
    const remove = (scope: 'everyone' | 'me') => () =>
      void chat.deleteMessage(message.id, scope).catch(fail(t.chat.deleteFailed));
    const forEveryone = !message.isTombstone && chat.canDeleteForEveryone(message);
    showDialog(t.chat.deleteMessageTitle, forEveryone ? undefined : t.chat.deleteForMeText, [
      ...(forEveryone ? [{ text: t.chat.deleteForEveryone, style: 'destructive' as const, onPress: remove('everyone') }] : []),
      { text: t.chat.deleteForMe, style: forEveryone ? undefined : ('destructive' as const), onPress: remove('me') },
      { text: t.chat.cancel, style: 'cancel' as const },
    ]);
  };
  const canReply = (message: ChatTimelineMessage) =>
    canMessage && !message.delivery && !message.isTombstone && !message.isBlocked;
  const menuActions = (message: ChatTimelineMessage): MessageMenuAction[] => {
    const copy = copyText(message);
    return [
      ...(canReply(message)
        ? [{ id: 'reply' as const, label: t.chat.reply, icon: 'arrow-undo-outline' as const, onPress: () => startReply(message) }]
        : []),
      ...(copy
        ? [{ id: 'copy' as const, label: t.chat.copy, icon: 'copy-outline' as const, onPress: () => void Clipboard.setStringAsync(copy).catch(fail(t.chat.couldNotCopy)) }]
        : []),
      ...(chat.canEdit(message)
        ? [{ id: 'edit' as const, label: t.chat.edit, icon: 'pencil-outline' as const, onPress: () => startEditing(message) }]
        : []),
      { id: 'delete', label: t.chat.delete, icon: 'trash-outline', onPress: () => confirmDelete(message) },
    ];
  };

  const handleSend = () => {
    const text = draft.trim();
    if (!canMessage || !text) return;
    if (editing) {
      if (savingEdit) return;
      setSavingEdit(true);
      chat
        .editText(editing.id, text)
        .then(stopEditing, fail(t.chat.editFailed))
        .finally(() => setSavingEdit(false));
      return;
    }
    try {
      chat.sendText(text, replyingTo ?? undefined);
      setReplyingTo(null);
      setDraft('');
    } catch (err) {
      fail(t.chat.messageNotSent)(err);
    }
  };

  const handleChangeDraft = (value: string) => {
    setDraft(value);
    if (canMessage) chat.setTyping(value.trim().length > 0);
  };

  /** A photo, a video, a sound or any other file. */
  const attachFrom = async (source: ChatPick) => {
    try {
      const file = await pickChatMedia(source);
      if (!file) return;
      chat.sendMedia(
        file.type,
        { uri: file.uri, name: file.name, mimeType: file.mimeType, sizeBytes: file.size },
        file.durationSeconds,
        takeReply(),
      );
    } catch (err) {
      if (err instanceof CameraPermissionError) showDialog(t.chat.messageNotSent, t.common.cameraPermission);
      else fail(t.chat.messageNotSent)(err);
    }
  };
  const [attachOpen, setAttachOpen] = useState(false);
  const [sharingLocation, setSharingLocation] = useState(false);
  const attach = (kind: AttachKind) => {
    switch (kind) {
      case 'camera':
        // The iPhone camera switches between photo and video by itself.
        if (Platform.OS === 'ios') {
          void attachFrom('camera');
          return;
        }
        showDialog(t.chat.attachCamera, undefined, [
          { text: t.common.takePhoto, onPress: () => void attachFrom('camera-photo') },
          { text: t.chat.recordVideo, onPress: () => void attachFrom('camera-video') },
          { text: t.chat.cancel, style: 'cancel' },
        ]);
        return;
      case 'photos':
        void attachFrom('library');
        return;
      case 'files':
        void attachFrom('files');
        return;
      case 'location':
        setSharingLocation(true);
        return;
      case 'contact':
        pickContact().then(
          (contact) => contact && chat.sendContact(contact, takeReply()),
          fail(t.chat.contactNotShared),
        );
        return;
    }
  };

  // Set while a voice note is being recorded; the recorder replaces the message box.
  const [recordingVoice, setRecordingVoice] = useState<RecordingMode | null>(null);
  const voiceRecorder = useRef<VoiceRecorderHandle>(null);

  const openOfferComposer = () => {
    if (!canNegotiate) return;
    if (remainingOffers <= 0) {
      showDialog(t.chat.offerLimitReached, t.chat.offerLimitReachedText);
      return;
    }
    const pending = conversation?.currentOffer?.status === 'PENDING' ? conversation.currentOffer : undefined;
    setOfferSheet(pending && pending.senderRole !== viewerSide ? { mode: 'counter', reference: pending } : { mode: 'offer', reference: pending });
  };

  const acceptOffer = (offer: PriceOfferItem) => {
    showDialog(
      t.chat.agreeOnPriceTitle,
      t.chat.agreeOnPriceText(`${offer.currency} ${offer.amount.toLocaleString()}`),
      [
        { text: t.chat.cancel, style: 'cancel' },
        { text: t.chat.agreeAndConfirm, onPress: () => void workspace.acceptOffer(offer.id).catch(fail(t.chat.couldNotAcceptOffer)) },
      ],
    );
  };

  const denyOffer = (offer: PriceOfferItem) => {
    const canCounter = remainingOffers > 0;
    showDialog(
      t.chat.denyOfferTitle,
      canCounter ? `${t.chat.denyOfferText} ${t.chat.denyOfferCounterHint}` : t.chat.denyOfferText,
      [
        { text: t.chat.keepNegotiating, style: 'cancel' },
        ...(canCounter ? [{ text: t.chat.counterInstead, onPress: () => setOfferSheet({ mode: 'counter' as const, reference: offer }) }] : []),
        { text: t.chat.deny, style: 'destructive' as const, onPress: () => setReasonFlow({ flow: 'deny-offer', offer }) },
      ],
    );
  };

  const runLifecycleAction = (action: SingleStep) => {
    switch (action.kind) {
      case 'accept-request':
        if (pendingOffer) {
          void acceptIncoming(pendingOffer);
          return;
        }
        void workspace.acceptRequest().catch(fail(t.chat.couldNotAcceptRequest));
        return;
      case 'make-offer':
        openOfferComposer();
        return;
      case 'confirm-cooperation':
        showDialog(
          t.chat.confirmAndStartTitle,
          t.chat.confirmAndStartText,
          [
            { text: t.chat.notYet, style: 'cancel' },
            { text: t.chat.confirm, onPress: () => void workspace.confirmCooperation().catch(fail(t.chat.couldNotConfirm)) },
          ],
        );
        return;
      case 'work-step':
        void workspace.updateWorkStatus(action.next).catch(fail(t.chat.couldNotUpdateJob));
        return;
      case 'finish-job':
      case 'confirm-completion':
        showDialog(
          action.kind === 'finish-job' ? t.chat.markFinishedTitle : t.chat.confirmDoneTitle,
          action.kind === 'finish-job'
            ? t.chat.markFinishedText
            : t.chat.confirmDoneText,
          [
            { text: t.chat.cancel, style: 'cancel' },
            { text: t.chat.confirm, onPress: () => void workspace.completeWork().catch(fail(t.chat.couldNotUpdateJob)) },
          ],
        );
        return;
    }
  };

  // Cancel button on the request card.
  const cancelLabel =
    lifecycle.cancellation === 'pull-out'
      ? t.chat.cancelLabelPullOut
      : lifecycle.cancellation === 'decline-request'
        ? t.chat.cancelLabelDecline
        : lifecycle.cancellation === 'cancel-open-job'
          ? t.chat.cancelLabelCancelRequest
          : lifecycle.cancellation === 'restricted'
            ? isTechnician ? t.chat.requestCancellation : t.chat.cancelLabelCancelJob
            : null;
  const startCancel = () => {
    if (lifecycle.cancellation === 'none') return;
    setReasonFlow({ flow: lifecycle.cancellation });
  };

  const reasonCopy: Record<ReasonFlow, { title: string; description: string; confirm: string; required: boolean }> = {
    'pull-out': {
      title: isTechnician ? t.chat.pullOutTitleTechnician : t.chat.pullOutTitleClient,
      description: isTechnician
        ? t.chat.pullOutTextTechnician
        : t.chat.pullOutTextClient,
      confirm: t.chat.pullOut,
      required: true,
    },
    'decline-request': {
      title: t.chat.declineRequestTitle,
      description: t.chat.declineRequestText,
      confirm: t.chat.declineRequest,
      required: true,
    },
    'cancel-open-job': {
      title: t.chat.cancelRequestTitle,
      description: t.chat.cancelRequestText,
      confirm: t.chat.cancelRequest,
      required: true,
    },
    restricted: {
      title: isTechnician ? t.chat.requestCancellation : t.chat.cancelJobTitle,
      description: isTechnician
        ? t.chat.restrictedTextTechnician
        : t.chat.restrictedTextClient,
      confirm: isTechnician ? t.chat.sendForReview : t.chat.cancelJob,
      required: true,
    },
    'deny-offer': {
      title: t.chat.denyOffer,
      description: t.chat.denyOfferReasonText,
      confirm: t.chat.denyOffer,
      required: false,
    },
    hold: {
      title: t.chat.holdTitle,
      description: t.chat.holdText,
      confirm: t.chat.putOnHold,
      required: true,
    },
  };

  const submitReason = async (reason: string) => {
    if (!reasonFlow) return;
    switch (reasonFlow.flow) {
      case 'pull-out':
        await workspace.pullOut(reason);
        return;
      case 'decline-request':
        await workspace.declineRequest(reason);
        return;
      case 'cancel-open-job':
        await workspace.cancelOpenJob(reason);
        return;
      case 'restricted': {
        const result = await workspace.cancelAfterAgreement(reason);
        if (isTechnician) {
          showDialog(t.chat.cancellationRequested, result?.message ?? t.chat.adminWillReview);
        }
        return;
      }
      case 'deny-offer':
        if (reasonFlow.offer) await workspace.declineOffer(reasonFlow.offer.id, reason);
        return;
      case 'hold':
        await workspace.updateWorkStatus('ON_HOLD', reason);
        return;
    }
  };

  const openAttachment = (message: ChatTimelineMessage) => {
    const url = message.downloadUrl;
    if (!url) return;
    Linking.openURL(url).catch(() => showDialog(t.chat.unableToOpenAttachment, t.chat.tryAgainInMoment));
  };

  const handleFailedPress = (message: ChatTimelineMessage) => {
    showDialog(t.chat.messageNotSent, message.deliveryError ?? t.chat.messageNotDelivered, [
      { text: t.chat.retry, onPress: () => chat.retryMessage(message.id) },
      { text: t.chat.delete, style: 'destructive', onPress: () => chat.discardMessage(message.id) },
      { text: t.chat.cancel, style: 'cancel' },
    ]);
  };

  // ── Client: request routing state before a technician is assigned ──────
  const awaitingTechnician = !isTechnician && !liveRoom && job?.status === 'OPEN' && !job.currentTechnician;
  /**
   * The last technician left during the negotiation and no request has gone out
   * since. A request sent afterwards that was declined or expired is newer than
   * the end of the old assignment, and then its own message shows instead.
   */
  const assignmentEndedAt = Date.parse(room?.assignment?.endedAt ?? room?.disabledAt ?? '');
  const lastAnswerAt = Date.parse(routing?.respondedAt ?? routing?.expiresAt ?? '');
  const leftNegotiation =
    releasedFromRoom &&
    job?.dispatchStatus !== 'OFFERED' &&
    !(Number.isFinite(lastAnswerAt) && (!Number.isFinite(assignmentEndedAt) || lastAnswerAt > assignmentEndedAt));
  const requestDelivered = awaitingTechnician && job?.dispatchStatus === 'OFFERED';
  // Time left for them to answer: a few minutes online, up to two hours when offline.
  const requestSecondsLeft = useSecondsUntil(requestDelivered ? routing?.expiresAt : null);
  const routedName = proposedTechnician?.name ?? routing?.technicianName ?? localJob?.technician?.name ?? null;
  const routedAvatar = proposedTechnician?.avatarUrl ?? routing?.technicianProfilePictureUrl ?? undefined;
  const chooseAnotherTechnician = () => {
    if (!jobId) return;
    router.push({
      pathname: '/select-technician',
      params: { jobId, service: summary?.service ?? '', description: summary?.description ?? '' },
    });
  };
  // Fundi routes the request to the best eligible technician not asked yet.
  const findAnotherTechnician = async () => {
    if (!jobId) return;
    setAutoRouting(true);
    try {
      await retryJobDispatch(jobId);
      await workspace.refresh();
    } catch (err) {
      fail(t.chat.noTechnicianFound)(err);
    } finally {
      setAutoRouting(false);
    }
  };
  const feeValidUntil = job?.bookingPayment?.validUntil ? new Date(job.bookingPayment.validUntil) : null;
  const feeValidityText =
    feeValidUntil && !Number.isNaN(feeValidUntil.getTime())
      ? t.chat.feeValidUntil(feeValidUntil.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }))
      : null;
  const resendToSameTechnician = async () => {
    if (!jobId || !proposedTechnicianId) return;
    try {
      await proposeTechnicianToJob(jobId, proposedTechnicianId);
      await workspace.refresh();
    } catch (err) {
      fail(t.chat.requestNotSent)(err);
    }
  };

  // ── Technician: answer a request routed to them ─────────────────────────
  async function acceptIncoming(offer: TechnicianOfferItem) {
    setAcceptingOffer(true);
    try {
      await acceptTechnicianOffer(offer.id);
      // Keep showing the request until the job's chat room loads.
      setAcceptedOffer(offer);
      chat.retryResolve();
    } catch (err) {
      fail(t.chat.couldNotAcceptThisRequest)(err);
    } finally {
      setAcceptingOffer(false);
    }
  }

  // ── Loading / not found ─────────────────────────────────────────────────
  const hasAnything = Boolean(room || conversation || job || pendingOffer);
  const stillLoading =
    chat.resolution === 'resolving' ||
    ((isTechnician || account?.role === 'TECHNICIAN') && !offersLoaded) ||
    (roomSettled && !room && workspace.isLoading && Boolean(jobId));
  const closedRequestView = closedRequest && requestOffer
    ? {
        expired: {
          icon: 'time-outline' as const,
          title: t.chat.requestExpiredTitle,
          text: t.chat.requestExpiredText(requestOffer.customer?.fullName?.trim() || t.chat.theClient, requestOffer.job.service),
        },
        cancelled: { icon: 'close-circle-outline' as const, title: t.chat.requestCancelledTitle, text: t.chat.requestCancelledText },
        declined: { icon: 'close-circle-outline' as const, title: t.chat.requestDeclinedTitle, text: t.chat.requestDeclinedText },
      }[closedRequest]
    : null;
  if (!hasAnything) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <View style={[styles.topBar, { paddingTop: Platform.OS === 'web' ? 14 : insets.top + 8, borderBottomColor: colors.border, backgroundColor: colors.card }]}>
          <BackButton onPress={goBack} />
          <Text style={[styles.headerName, { color: colors.foreground, marginLeft: 10 }]}>{t.chat.chat}</Text>
        </View>
        {closedRequestView && chat.resolution !== 'resolving' ? (
          <View style={styles.centerState} testID={`chat-request-${closedRequest}`}>
            <Ionicons name={closedRequestView.icon} size={40} color={colors.mutedForeground} />
            <Text style={[styles.centerTitle, { color: colors.foreground }]}>{closedRequestView.title}</Text>
            <Text style={[styles.centerText, { color: colors.mutedForeground }]}>{closedRequestView.text}</Text>
            <Button label={t.chat.backToChats} size="small" onPress={goToList} style={{ marginTop: 14 }} />
          </View>
        ) : stillLoading ? (
          <SkeletonChat label={t.chat.openingConversation} testID="chat-loading" />
        ) : (
        <View style={styles.centerState}>
          {chat.resolution === 'error' || workspace.loadError ? (
            <>
              <Ionicons name="cloud-offline-outline" size={40} color={colors.mutedForeground} />
              <Text style={[styles.centerTitle, { color: colors.foreground }]}>{t.chat.cantReachChat}</Text>
              <Text style={[styles.centerText, { color: colors.mutedForeground }]}>
                {chat.resolveError ?? workspace.loadError ?? t.chat.checkConnection}
              </Text>
              <Button
                label={t.tryAgain}
                size="small"
                onPress={() => {
                  chat.retryResolve();
                  void workspace.refresh();
                }}
                style={{ marginTop: 14 }}
              />
            </>
          ) : (
            <>
              <Ionicons name="chatbubbles-outline" size={40} color={colors.mutedForeground} />
              <Text style={[styles.centerTitle, { color: colors.foreground }]}>{t.chat.chatNotOpenYet}</Text>
              <Text style={[styles.centerText, { color: colors.mutedForeground }]}>
                {t.chat.chatOpensOnceAssigned}
              </Text>
            </>
          )}
        </View>
        )}
      </View>
    );
  }

  // ── Rendering helpers ───────────────────────────────────────────────────
  const separatorFor = (index: number) => {
    const item = timeline[index];
    const older = timeline[index + 1];
    const show = !older || new Date(older.at).toDateString() !== new Date(item.at).toDateString();
    return show ? (
      <View style={styles.dateSeparatorWrap}>
        <View style={[styles.dateSeparatorPill, { backgroundColor: colors.muted + '40' }]}>
          <Text style={[styles.dateSeparatorText, { color: colors.mutedForeground }]}>{dateLabel(item.at, t.chat, locale)}</Text>
        </View>
      </View>
    ) : null;
  };

  const systemBanner = (text: string, at: string, icon: keyof typeof Ionicons.glyphMap = 'information-circle-outline', tone = colors.primary) => (
    <View style={styles.systemWrap}>
      <View style={[styles.systemBanner, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
        <Ionicons name={icon} size={14} color={tone} />
        <Text style={[styles.systemText, { color: colors.secondaryForeground }]}>{text}</Text>
      </View>
      <Text style={[styles.systemTime, { color: colors.mutedForeground }]}>{formatTime(at, locale)}</Text>
    </View>
  );

  const renderConversationItem = (message: ConversationMessageItem) => {
    if (message.type === 'PRICE_OFFER' && message.offer) {
      const offer = message.offer;
      const isMine = offer.senderRole === viewerSide;
      return (
        <OfferCard
          offer={offer}
          isMine={isMine}
          senderName={nameForSide(offer.senderRole)}
          countered={Boolean(
            conversation?.messages.some(
              (other) => other.type === 'PRICE_OFFER' && other.id !== message.id && other.createdAt > message.createdAt,
            ),
          )}
          time={formatTime(message.createdAt, locale)}
          receipt={isMine ? (offersSeenAt >= Date.parse(message.createdAt) ? 'seen' : 'sent') : undefined}
        />
      );
    }
    if (message.type === 'TECHNICIAN_RESPONSE') {
      const declined = message.metadata?.decision === 'DECLINED';
      const reason = typeof message.metadata?.reason === 'string' ? message.metadata.reason : null;
      const text = isTechnician
        ? declined
          ? reason ? t.chat.youDeclinedReason(reason) : t.chat.youDeclined
          : t.chat.youAccepted
        : declined
          ? reason ? t.chat.theyDeclinedReason(nameForSide('TECHNICIAN'), reason) : t.chat.theyDeclined(nameForSide('TECHNICIAN'))
          : t.chat.theyAccepted(nameForSide('TECHNICIAN'));
      return systemBanner(text, message.createdAt, declined ? 'close-circle-outline' : 'checkmark-circle-outline', declined ? colors.destructive : colors.success);
    }
    if (message.type === 'SYSTEM') {
      const agreed = message.text?.startsWith('Agreed');
      return systemBanner(message.text ?? t.chat.update, message.createdAt, agreed ? 'ribbon-outline' : 'information-circle-outline', agreed ? colors.success : colors.primary);
    }
    // Negotiation text notes render as regular bubbles.
    const isMe = message.senderRole === viewerSide;
    return (
      <View style={[styles.msgWrapper, isMe ? styles.msgRight : styles.msgLeft]}>
        <View
          style={[
            styles.chatBubble,
            isMe ? styles.bubbleMe : [styles.bubbleOther, { borderColor: colors.border }],
            { backgroundColor: isMe ? colors.primary : colors.card },
          ]}
        >
          <Text style={[styles.bubbleText, { color: isMe ? colors.primaryForeground : colors.foreground }]}>{message.text}</Text>
          <View style={styles.bubbleMeta}>
            <Text style={[styles.bubbleTime, { color: isMe ? colors.primaryForeground + 'B3' : colors.mutedForeground }]}>
              {formatTime(message.createdAt)}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  const renderChatItem = (item: ChatTimelineMessage) => {
    if (item.type === 'SYSTEM' || item.senderRole === 'SYSTEM' || item.senderRole === 'ADMIN') {
      return systemBanner(
        item.senderRole === 'ADMIN' ? t.chat.supportPrefix(item.text ?? '') : item.text ? chatNoteText(item.text, viewerSide) : t.chat.update,
        item.createdAt,
        item.senderRole === 'ADMIN' ? 'shield-checkmark-outline' : 'information-circle-outline',
      );
    }
    const isMe = item.senderId === account?.id;
    const textColor = isMe ? colors.primaryForeground : colors.foreground;
    const metaColor = isMe ? colors.primaryForeground + 'B3' : colors.mutedForeground;
    const hidden = item.isTombstone || item.isBlocked;
    const imageUri = item.type === 'IMAGE' ? item.localUri ?? item.downloadPath ?? item.downloadUrl : null;

    const deliveryIcon = !isMe ? null : item.delivery === 'sending' ? (
      <Ionicons name="time-outline" size={12} color={metaColor} />
    ) : item.delivery === 'failed' ? (
      <Ionicons name="alert-circle" size={13} color={colors.destructive} />
    ) : (
      <MessageTicks state={receiptOf(item)} color={metaColor} onBubble />
    );

    const hold = () => openMenu(item);
    const meta = (
      <>
        {item.editedAt && !hidden ? <Text style={[styles.bubbleTime, { color: metaColor }]}>{t.chat.edited} · </Text> : null}
        <Text style={[styles.bubbleTime, { color: metaColor }]}>{formatTime(item.createdAt, locale)}</Text>
        {deliveryIcon}
      </>
    );
    const isVoice = item.type === 'VOICE_NOTE' && !hidden;

    let content: React.ReactNode;
    if (hidden) {
      content = (
        <Text style={[styles.bubbleText, styles.hiddenText, { color: metaColor }]}>
          {item.isTombstone ? t.chat.messageDeleted : t.chat.messageRemoved}
        </Text>
      );
    } else if (imageUri) {
      content = <ChatPhoto uri={imageUri} onPress={setPreviewUri} onLongPress={hold} />;
    } else if (item.type === 'VOICE_NOTE') {
      content = (
        <VoiceNotePlayer
          // Through the API, like photos: the storage's own link may not be reachable from here.
          uri={item.localUri ?? item.downloadPath ?? item.downloadUrl}
          mimeType={item.mimeType}
          durationSeconds={item.durationSeconds}
          waveform={item.waveform}
          sender={isMe ? { name: profile?.name ?? '', photoUri: profile?.photoUri } : { name: otherName, photoUri: otherPhoto }}
          footer={meta}
          textColor={textColor}
          metaColor={metaColor}
          bubbleColor={isMe ? colors.primary : colors.card}
          onLongPress={hold}
        />
      );
    } else if (item.type === 'VIDEO') {
      const seconds = item.durationSeconds ? Math.round(item.durationSeconds) : 0;
      content = (
        <VideoCard
          uri={item.localUri ?? item.downloadPath ?? item.downloadUrl}
          detail={[
            seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '',
            formatBytes(item.sizeBytes),
          ].filter(Boolean).join(' · ')}
          pending={item.delivery === 'sending'}
          textColor={textColor}
          metaColor={metaColor}
          onLongPress={hold}
        />
      );
    } else if (item.type === 'LOCATION' && item.payload) {
      content = <LocationCard place={item.payload as ChatLocationPayload} textColor={textColor} metaColor={metaColor} onLongPress={hold} />;
    } else if (item.type === 'CONTACT' && item.payload) {
      content = <ContactCard contact={item.payload as ChatContactPayload} textColor={textColor} metaColor={metaColor} onLongPress={hold} />;
    } else if (item.type === 'FILE') {
      const label = item.fileName || t.chat.document;
      const detail = formatBytes(item.sizeBytes);
      content = (
        <Pressable onPress={() => openAttachment(item)} onLongPress={hold} delayLongPress={350} disabled={!item.downloadUrl} style={styles.attachmentRow}>
          <MaterialCommunityIcons name="file-document-outline" size={22} color={textColor} />
          <View style={{ flexShrink: 1 }}>
            <Text numberOfLines={1} style={[styles.attachmentName, { color: textColor }]}>{label}</Text>
            {detail ? <Text style={[styles.attachmentDetail, { color: metaColor }]}>{detail}</Text> : null}
          </View>
        </Pressable>
      );
    } else {
      content = <Text style={[styles.bubbleText, { color: textColor }]}>{item.text}</Text>;
    }

    return (
      <SwipeToReply enabled={canReply(item)} onReply={() => startReply(item)}>
      <View style={[styles.msgWrapper, isMe ? styles.msgRight : styles.msgLeft]}>
        <Pressable
          disabled={item.delivery === 'sending'}
          onPress={() => item.delivery === 'failed' && handleFailedPress(item)}
          onLongPress={hold}
          delayLongPress={350}
          testID={`message-${item.id}`}
          style={[
            styles.chatBubble,
            isMe ? styles.bubbleMe : [styles.bubbleOther, { borderColor: colors.border }],
            { backgroundColor: isMe ? colors.primary : colors.card, opacity: item.delivery === 'sending' ? 0.7 : 1 },
          ]}
        >
          {item.replyTo && !hidden ? (
            <QuotedMessage
              reply={item.replyTo}
              name={item.replyTo.senderId === account?.id ? t.chat.you : otherName}
              textColor={textColor}
            />
          ) : null}
          {content}
          {isVoice ? null : <View style={styles.bubbleMeta}>{meta}</View>}
        </Pressable>
        {item.reactions?.length ? <ReactionChips reactions={item.reactions} onPress={hold} /> : null}
        {item.delivery === 'failed' ? (
          <Text style={[styles.failedText, { color: colors.destructive }]}>{t.chat.notSentTapRetry}</Text>
        ) : null}
        {item.delivery === 'failed' && item.deliveryError ? (
          <Text style={[styles.failedText, { color: colors.mutedForeground }]}>{item.deliveryError}</Text>
        ) : null}
      </View>
      </SwipeToReply>
    );
  };

  const renderItem = ({ item, index }: { item: TimelineItem; index: number }) => (
    <View>
      {separatorFor(index)}
      {item.kind === 'chat' ? renderChatItem(item.message) : renderConversationItem(item.message)}
    </View>
  );

  // Request card pinned at the start of the conversation (footer of an inverted list).
  const listStart = (
    <View>
      {chat.hasOlder ? (
        <Pressable onPress={() => void chat.loadOlder()} style={styles.loadOlder} disabled={chat.isLoadingOlder}>
          {chat.isLoadingOlder ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={[styles.loadOlderText, { color: colors.primary }]}>{t.chat.loadEarlier}</Text>
          )}
        </Pressable>
      ) : null}
      {pendingOffer ? (
        <IncomingRequestIntro
          offer={pendingOffer}
          secondsLeft={offerSecondsLeft}
          accepted={Boolean(acceptedOffer)}
          onPreviewImage={setPreviewUri}
        />
      ) : summary ? (
        <RequestCard
          summary={summary}
          badge={lifecycle.badge}
          cancelLabel={cancelLabel}
          cancelHint={lifecycle.cancellation === 'restricted' && isTechnician ? t.chat.needsAdminReview : null}
          onCancel={startCancel}
          onPreviewImage={setPreviewUri}
        />
      ) : null}
      {awaitingTechnician ? (
        <View
          style={[styles.dispatchCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          testID="chat-dispatch-status"
        >
          <View style={styles.dispatchRow}>
            {leftNegotiation ? (
              <View style={[styles.dispatchIcon, { backgroundColor: colors.secondary }]}>
                <Ionicons name="swap-horizontal" size={18} color={colors.primary} />
              </View>
            ) : (
              <ProfileAvatar uri={routedAvatar} name={routedName ?? t.chat.technician} size={36} />
            )}
            <View style={{ flex: 1 }}>
              <Text style={[styles.dispatchTitle, { color: colors.foreground }]}>
                {requestDelivered
                  ? routedName ? t.chat.requestSentTo(routedName) : t.chat.requestSentToTechnician
                  : leftNegotiation
                    ? t.chat.technicianNoLongerOnJob
                  : proposalError && !routing
                    ? t.chat.requestNotDelivered
                    : routedName ? t.chat.nameDidntAccept(routedName) : t.chat.technicianDidntAccept}
              </Text>
              <Text style={[styles.dispatchText, { color: colors.mutedForeground }]}>
                {requestDelivered
                  ? requestSecondsLeft !== null && requestSecondsLeft > 0
                    ? t.chat.inInboxTimeLeft(formatWait(requestSecondsLeft))
                    : t.chat.inInbox
                  : leftNegotiation
                    ? t.chat.negotiationEndedText
                  : proposalError && !routing
                    ? proposalError
                    : routing?.status === 'EXPIRED'
                      ? t.chat.requestTimedOutText
                      : routing?.status === 'REJECTED'
                        ? t.chat.theyDeclinedText
                        : t.chat.declinedOrTimedOutText}
              </Text>
              {!requestDelivered && feeValidityText ? (
                <Text style={[styles.dispatchText, { color: colors.mutedForeground }]}>{feeValidityText}</Text>
              ) : null}
            </View>
            {requestDelivered ? <ActivityIndicator color={colors.primary} /> : null}
          </View>
          {!requestDelivered ? (
            <>
              <Button
                label={t.chat.letTapFundiFind}
                size="small"
                onPress={() => void findAnotherTechnician()}
                loading={autoRouting}
                disabled={autoRouting}
                style={{ marginTop: 10 }}
                testID="chat-auto-route"
              />
              <View style={styles.dispatchActions}>
                {proposedTechnicianId && !leftNegotiation ? (
                  <Button label={t.chat.sendAgain} size="small" variant="outline" onPress={() => void resendToSameTechnician()} disabled={autoRouting} style={{ flex: 1 }} />
                ) : null}
                <Button
                  label={t.chat.chooseMyself}
                  size="small"
                  variant="outline"
                  onPress={chooseAnotherTechnician}
                  disabled={autoRouting}
                  style={{ flex: 1 }}
                  testID="chat-choose-technician"
                />
              </View>
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  // Kept to a word or two: next to three buttons on a narrow phone, anything longer wraps.
  const inputPlaceholder = !liveRoom
    ? pendingOffer
      ? t.chat.placeholderAcceptFirst
      : t.chat.placeholderNotOpen
    : lockReason
      ? t.chat.chatClosed
      : feeBlocksClient
        ? feeStatus === 'checking' ? t.chat.placeholderChecking : t.chat.placeholderPayToChat
        : t.chat.message;

  // Once the technician sets off, the header says where the work stands.
  const liveWorkStatus = lifecycle.isTerminal
    ? null
    : ({
        HEADING_TO_LOCATION: t.chat.headingToLocation,
        ARRIVED: t.chat.arrived,
        IN_PROGRESS: t.chat.inProgress,
        ON_HOLD: t.chat.onHold,
      } as Partial<Record<string, string>>)[lifecycle.workStatus] ?? null;

  // ── The viewer's next step, asked under the latest message ──────────────
  const nextStep = (): { text: string; choices: PromptChoice[] } | null => {
    const { action } = lifecycle;
    // A new request is answered in the bar at the bottom.
    if (!action || pendingOffer) return null;
    // Clients must pay before acting on the negotiation.
    if (feeBlocksClient && action.kind !== 'confirm-completion') return null;
    if (action.kind === 'respond-offer') {
      if (!canNegotiate) return null;
      const { offer } = action;
      return {
        text: t.chat.offerPrompt(nameForSide(offer.senderRole), `${offer.currency} ${offer.amount.toLocaleString()}`),
        choices: [
          {
            label: t.chat.accept,
            onPress: () => acceptOffer(offer),
            loading: workspace.busy === 'accept-offer',
            testID: `offer-accept-${offer.id}`,
          },
          ...(remainingOffers > 0
            ? [
                {
                  label: t.chat.counter,
                  onPress: () => setOfferSheet({ mode: 'counter' as const, reference: offer }),
                  variant: 'outline' as const,
                  testID: `offer-counter-${offer.id}`,
                },
              ]
            : []),
          {
            label: t.chat.deny,
            onPress: () => denyOffer(offer),
            variant: 'danger',
            loading: workspace.busy === 'decline-offer',
            testID: `offer-deny-${offer.id}`,
          },
        ],
      };
    }
    const busyKey = {
      'accept-request': 'accept-request',
      'make-offer': 'send-offer',
      'confirm-cooperation': 'confirm',
      'work-step': action.kind === 'work-step' ? `work-${action.next}` : '',
      'finish-job': 'complete',
      'confirm-completion': 'complete',
    }[action.kind];
    return {
      text: lifecycle.headline,
      choices: [
        {
          label: actionLabelFor(action, lifecycle.workStatus, t.chat),
          onPress: () => runLifecycleAction(action),
          loading: workspace.busy === busyKey,
          testID: 'chat-next-step-action',
        },
        ...(lifecycle.canHold
          ? [
              {
                label: t.chat.putOnHold,
                onPress: () => setReasonFlow({ flow: 'hold' }),
                variant: 'outline' as const,
                testID: 'chat-next-step-hold',
              },
            ]
          : []),
      ],
    };
  };
  const prompt = nextStep();

  return (
    <KeyboardSpace style={{ backgroundColor: colors.background }}>
      {/* Header */}
      <View style={[styles.topBar, { paddingTop: Platform.OS === 'web' ? 14 : insets.top + 8, borderBottomColor: colors.border, backgroundColor: colors.card }]}>
        <BackButton onPress={goBack} />
        <Pressable
          disabled={!technicianProfileId}
          onPress={() =>
            technicianProfileId &&
            router.push({ pathname: `/technician/${technicianProfileId}` as any, params: jobId ? { requestId: jobId } : {} })
          }
          accessibilityRole="button"
          accessibilityLabel={t.chat.viewProfile(otherName)}
          style={styles.headerIdentity}
          testID="chat-header-identity"
        >
          <ProfileAvatar uri={otherAvatar} name={otherName} size={38} style={styles.headerAvatarWrap} testID="chat-header-avatar" />
          <View style={styles.headerInfo}>
          <Text numberOfLines={1} style={[styles.headerName, { color: colors.foreground }]}>{otherName}</Text>
            {/* The service and the status each get their own line, cut short when too long. */}
            {summary?.service ? (
              <View style={[styles.headerServicePill, { backgroundColor: colors.secondary }]}>
                <MaterialCommunityIcons name={getServiceIcon(summary.service) as any} size={11} color={colors.primary} />
                <Text numberOfLines={1} style={[styles.headerServiceText, { color: colors.primary }]}>{summary.service}</Text>
              </View>
            ) : null}
            <Text numberOfLines={1} ellipsizeMode="tail" testID="chat-header-status" style={[styles.headerJobStatus, { color: chat.otherTyping ? colors.primary : colors.mutedForeground }]}>
              {chat.otherTyping
                ? t.chat.typing
                : liveWorkStatus
                  ? liveWorkStatus
                : lifecycle.isPriceAgreed && lifecycle.agreedAmount
                  ? t.chat.amountAgreed(`${lifecycle.currency} ${lifecycle.agreedAmount.toLocaleString()}`)
                  : awaitingTechnician
                    ? requestDelivered ? t.chat.requestSentAwaitingReply : t.chat.notAssignedYet
                    : isTechnician ? t.chat.client : t.chat.yourTechnician}
            </Text>
          </View>
        </Pressable>
        <View style={styles.headerActionsRow}>
          {/* Numbers are shared only once both sides confirm the deal. */}
          {otherPhone && lifecycle.dealConfirmed ? (
            <Pressable
              accessibilityLabel={t.chat.call}
              onPress={() => void Linking.openURL(`tel:${otherPhone}`)}
              style={[styles.headerIconBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
            >
              <Ionicons name="call" size={17} color={colors.primary} />
            </Pressable>
          ) : null}
          {chatDispute || (job?.status === 'CANCELLED' && Boolean(job.currentTechnician)) ? (
            <Pressable
              accessibilityLabel={chatDispute ? t.chat.viewDispute : t.chat.reportDisagreement}
              onPress={() => {
                if (chatDispute) setShowDisputeDetails(true);
                else setShowDisputeReport(true);
              }}
              style={[
                styles.headerIconBtn,
                {
                  backgroundColor: chatDispute ? colors.primary + '20' : colors.secondary,
                  borderColor: chatDispute ? colors.primary : colors.border,
                },
              ]}
            >
              <Feather name="shield" size={16} color={colors.primary} />
            </Pressable>
          ) : null}
          <ProgressToggle
            expanded={progressOpen}
            onPress={() => setProgressOpen((open) => !open)}
            lifecycle={lifecycle}
          />
        </View>
      </View>

      {/* Active Dispute Banner */}
      {chatDispute ? (
        <Pressable
          onPress={() => setShowDisputeDetails(true)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingVertical: 9,
            backgroundColor: colors.primary + '18',
            borderBottomWidth: 1,
            borderBottomColor: colors.primary + '30',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
            <Feather name="shield" size={14} color={colors.primary} />
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.primary }}>
              {t.chat.disputeBanner(chatDispute.status.replace('_', ' '))}
            </Text>
          </View>
          <Text style={{ fontFamily: 'Inter_700Bold', fontSize: 11, color: colors.primary }}>{t.chat.detailsArrow}</Text>
        </Pressable>
      ) : null}

      {/* Progress stepper */}
      <JobProgressStepper
        lifecycle={lifecycle}
        expanded={progressOpen}
      />

      {/* Connection / sync state */}
      {room && (chat.socketStatus === 'disconnected' || chat.socketStatus === 'connecting') ? (
        <View style={[styles.connectionBar, { backgroundColor: colors.warning + '1A' }]} testID="chat-connection-banner">
          <ActivityIndicator size="small" color={colors.warning} />
          <Text style={[styles.connectionText, { color: colors.foreground }]}>
            {chat.socketStatus === 'connecting' ? t.chat.connecting : t.chat.reconnecting}
          </Text>
        </View>
      ) : null}
      {chat.historyError || workspace.loadError ? (
        <Pressable
          onPress={() => {
            void chat.refresh();
            void workspace.refresh();
          }}
          style={[styles.connectionBar, { backgroundColor: colors.destructive + '14' }]}
        >
          <Ionicons name="refresh" size={14} color={colors.destructive} />
          <Text style={[styles.connectionText, { color: colors.foreground }]}>
            {chat.historyError ?? workspace.loadError} {t.chat.tapToRetry}
          </Text>
        </Pressable>
      ) : null}

      {lockReason ? (
        <View style={styles.bannerPadding}>
          <Notice tone="warning" icon="lock-closed-outline" text={lockReason} />
        </View>
      ) : null}
      {firstMessage === 'true' && canMessage ? (
        <View style={styles.bannerPadding}>
          <Notice
            tone="success"
            icon="checkmark-circle-outline"
            text={isTechnician
              ? t.chat.assignedNotice
              : t.chat.feePaidNotice}
          />
        </View>
      ) : null}

      <FlatList
        inverted
        data={timeline}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        // Inverted: the header sits under the newest message.
        ListHeaderComponent={
          prompt ? (
            <NextStepPrompt
              text={prompt.text}
              choices={prompt.choices}
              busy={Boolean(workspace.busy)}
              completionDueAt={lifecycle.completionDueAt}
            />
          ) : undefined
        }
        ListFooterComponent={listStart}
        contentContainerStyle={styles.messageList}
        onEndReached={() => void chat.loadOlder()}
        onEndReachedThreshold={0.2}
        keyboardShouldPersistTaps="handled"
        // Scrolling the chat puts the keypad away.
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      />

      {/* Booking fee gate (clients only) */}
      {feeBlocksClient && !lifecycle.isTerminal && jobId ? (
        <View style={[styles.lockedBanner, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          {feeStatus === 'checking' ? (
            <View style={styles.lockedBannerTop}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.lockedBannerTitle, { color: colors.foreground, marginLeft: 10 }]}>{t.chat.verifyingFee}</Text>
            </View>
          ) : feeStatus === 'unknown' ? (
            <>
              <Text style={[styles.lockedBannerTitle, { color: colors.foreground }]}>{t.chat.couldNotConfirmFee}</Text>
              <Button label={t.chat.checkAgain} size="small" variant="outline" onPress={() => void workspace.refresh()} style={{ marginTop: 10 }} />
            </>
          ) : (
            <>
              <View style={styles.lockedBannerTop}>
                <View style={[styles.lockedIconCircle, { backgroundColor: colors.warning + '20' }]}>
                  <Ionicons name="lock-closed" size={18} color={colors.warning} />
                </View>
                <Text style={[styles.lockedBannerTitle, { color: colors.foreground, flex: 1, marginLeft: 10 }]}>
                  {t.chat.feePendingText}
                </Text>
              </View>
              <Button
                label={t.chat.payBookingFee}
                icon="arrow-forward"
                testID="chat-pay-booking-fee-button"
                onPress={() =>
                  router.push({
                    pathname: '/checkout/payment',
                    params: {
                      requestId: jobId,
                      service: summary?.service ?? '',
                      ...(localJob?.bookingFee?.amount ? { amount: String(localJob.bookingFee.amount) } : {}),
                    },
                  })
                }
                style={{ marginTop: 10 }}
              />
            </>
          )}
        </View>
      ) : null}

      {canRate ? (
        <RatingBar
          technicianName={otherName}
          state={ratingState}
          loading={ratingLoading}
          bottomInset={insets.bottom}
          onRate={(initialScore) => setRatingSheet({ initialScore })}
        />
      ) : pendingOffer && !acceptedOffer ? (
        <View
          style={[
            styles.answerBar,
            { backgroundColor: colors.card, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 12) },
          ]}
        >
          <Button
            label={t.chat.decline}
            variant="outline"
            onPress={() => setDecliningOffer(true)}
            disabled={acceptingOffer}
            style={styles.flex1}
            testID="incoming-request-decline"
          />
          <Button
            label={t.chat.acceptRequest}
            onPress={() => void acceptIncoming(pendingOffer)}
            loading={acceptingOffer}
            disabled={acceptingOffer}
            style={styles.flex1}
            testID="incoming-request-accept"
          />
        </View>
      ) : (
      /* Composer */
      <>
      {editing ? (
        <View style={[styles.editBar, { backgroundColor: colors.card, borderTopColor: colors.border }]} testID="chat-edit-bar">
          <Ionicons name="pencil" size={15} color={colors.primary} />
          <View style={styles.flex1}>
            <Text style={[styles.editTitle, { color: colors.primary }]}>{t.chat.editingMessage}</Text>
            <Text numberOfLines={1} style={[styles.editText, { color: colors.mutedForeground }]}>{editing.text}</Text>
          </View>
          <Pressable
            onPress={stopEditing}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t.chat.cancelEditing}
            testID="chat-edit-cancel"
          >
            <Ionicons name="close" size={20} color={colors.mutedForeground} />
          </Pressable>
        </View>
      ) : null}
      {replyingTo ? (
        <View style={[styles.editBar, { backgroundColor: colors.card, borderTopColor: colors.border }]} testID="chat-reply-bar">
          <Ionicons name="arrow-undo" size={15} color={colors.primary} />
          <View style={styles.flex1}>
            <Text numberOfLines={1} style={[styles.editTitle, { color: colors.primary }]}>
              {t.chat.replyingTo(replyingTo.senderId === account?.id ? t.chat.yourself : otherName)}
            </Text>
            <Text numberOfLines={1} style={[styles.editText, { color: colors.mutedForeground }]}>{describeChatMessage(replyingTo)}</Text>
          </View>
          <Pressable
            onPress={() => setReplyingTo(null)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t.chat.cancelReply}
            testID="chat-reply-cancel"
          >
            <Ionicons name="close" size={20} color={colors.mutedForeground} />
          </Pressable>
        </View>
      ) : null}
      <View
        style={[
          styles.inputBar,
          (editing || replyingTo) && styles.inputBarEditing,
          { backgroundColor: colors.card, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 12) },
        ]}
      >
        {recordingVoice ? (
          <VoiceRecorderBar
            ref={voiceRecorder}
            mode={recordingVoice}
            onCancel={() => setRecordingVoice(null)}
            onError={(message) => showDialog(t.chat.voiceNote, message)}
            onSend={(file, seconds) => {
              setRecordingVoice(null);
              chat.sendMedia('VOICE_NOTE', file, seconds, takeReply());
            }}
          />
        ) : (
        <>
        <Pressable
          disabled={!canNegotiate}
          onPress={openOfferComposer}
          accessibilityLabel={t.chat.proposePrice}
          testID="chat-offer-button"
          style={[styles.actionIconBtn, { backgroundColor: canNegotiate ? colors.primary + '18' : colors.muted, opacity: canNegotiate ? 1 : 0.6 }]}
        >
          <Feather name="tag" size={18} color={canNegotiate ? colors.primary : colors.mutedForeground} />
        </Pressable>
        <Pressable
          disabled={!canMessage}
          onPress={() => setAttachOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={t.chat.attach}
          testID="chat-attach-button"
          style={[styles.actionIconBtn, { backgroundColor: canMessage ? colors.primary + '18' : colors.muted, opacity: canMessage ? 1 : 0.6 }]}
        >
          <Feather name="plus" size={22} color={canMessage ? colors.primary : colors.mutedForeground} />
        </Pressable>
        <TextInput
          ref={inputRef}
          editable={canMessage}
          value={draft}
          onChangeText={handleChangeDraft}
          onBlur={() => chat.setTyping(false)}
          maxLength={CHAT_TEXT_MAX_LENGTH}
          multiline
          // Web renders a <textarea>; one row keeps it the same height as the buttons.
          {...(Platform.OS === 'web' ? { rows: 1 } : {})}
          onContentSizeChange={(event) => {
            const next = Math.min(INPUT_MAX_HEIGHT, Math.max(INPUT_MIN_HEIGHT, Math.ceil(event.nativeEvent.contentSize.height)));
            setInputHeight((current) => (current === next ? current : next));
          }}
          placeholder={inputPlaceholder}
          placeholderTextColor={colors.mutedForeground}
          style={[
            styles.textInput,
            {
              height: draft ? inputHeight : INPUT_MIN_HEIGHT,
              // Scroll only once the text is taller than the box can grow.
              ...(Platform.OS === 'web' ? ({ overflowY: inputHeight >= INPUT_MAX_HEIGHT ? 'auto' : 'hidden' } as object) : {}),
              backgroundColor: colors.background,
              borderColor: colors.border,
              color: colors.foreground,
              opacity: canMessage ? 1 : 0.6,
            },
          ]}
          testID="chat-message-input"
        />
        </>
        )}
        {(draft.trim() || editing) && !recordingVoice ? (
        <Pressable
          disabled={!canMessage || savingEdit || !draft.trim()}
          onPress={handleSend}
          accessibilityLabel={editing ? t.chat.saveEdit : t.chat.sendMessage}
          testID="chat-send-button"
          style={[styles.sendBtn, { backgroundColor: canMessage ? colors.primary : colors.muted }]}
        >
          <Ionicons name={editing ? 'checkmark' : 'send'} size={editing ? 22 : 18} color={canMessage ? colors.primaryForeground : colors.mutedForeground} />
        </Pressable>
        ) : (
        /* With nothing typed, the send button is the microphone. */
        <MicrophoneButton
          disabled={!canMessage}
          mode={recordingVoice}
          onMode={setRecordingVoice}
          recorder={voiceRecorder}
        />
        )}
      </View>
      </>
      )}

      <OfferSheet
        visible={Boolean(offerSheet)}
        mode={offerSheet?.mode ?? 'offer'}
        currency={lifecycle.currency}
        referenceAmount={offerSheet?.reference?.amount}
        remaining={remainingOffers}
        busy={workspace.busy === 'send-offer'}
        onClose={() => setOfferSheet(null)}
        onSubmit={async (amount, notes) => {
          await workspace.sendOffer(amount, notes);
        }}
      />
      <ReasonSheet
        visible={decliningOffer}
        title={t.chat.declineRequestTitle}
        description={t.chat.declineIncomingText}
        confirmLabel={t.chat.declineRequest}
        required={false}
        busy={false}
        onClose={() => setDecliningOffer(false)}
        onSubmit={async (reason) => {
          if (!pendingOffer) return;
          await rejectOffer(pendingOffer.id, reason || 'Technician unavailable');
          goToList();
        }}
      />
      <ActionDialog request={dialog} onClose={() => setDialog(null)} />
      <AttachSheet visible={attachOpen} onClose={() => setAttachOpen(false)} onChoose={attach} />
      {sharingLocation ? (
        <ShareLocationSheet
          onClose={() => setSharingLocation(false)}
          onSend={(place) => chat.sendLocation(place, takeReply())}
        />
      ) : null}
      {menuFor ? (
        <MessageMenu
          mine={menuFor.senderId === account?.id}
          preview={menuFor.type === 'TEXT' ? copyText(menuFor) ?? describeChatMessage(menuFor) : describeChatMessage(menuFor)}
          time={formatTime(menuFor.createdAt, locale)}
          reaction={menuFor.reactions?.find((r) => r.userId === account?.id)?.emoji}
          onReact={
            canMessage && !menuFor.isTombstone && !menuFor.isBlocked
              ? (emoji) => void chat.react(menuFor.id, emoji).catch(fail(t.chat.reactionFailed))
              : undefined
          }
          actions={menuActions(menuFor)}
          onClose={() => setMenuFor(null)}
        />
      ) : null}
      {canRate ? (
        <RatingSheet
          visible={Boolean(ratingSheet)}
          technicianName={otherName}
          state={ratingState}
          initialScore={ratingSheet?.initialScore}
          onClose={() => setRatingSheet(null)}
          onSubmit={async (input) => {
            if (!jobId) return;
            const saved = await submitJobRating(jobId, input);
            setRatingState((current) => (current ? { ...current, rating: saved } : { items: [], rating: saved }));
          }}
        />
      ) : null}
      <ReasonSheet
        visible={Boolean(reasonFlow)}
        title={reasonFlow ? reasonCopy[reasonFlow.flow].title : ''}
        description={reasonFlow ? reasonCopy[reasonFlow.flow].description : ''}
        confirmLabel={reasonFlow ? reasonCopy[reasonFlow.flow].confirm : ''}
        required={reasonFlow ? reasonCopy[reasonFlow.flow].required : true}
        busy={Boolean(workspace.busy)}
        onClose={() => setReasonFlow(null)}
        onSubmit={submitReason}
      />

      {previewUri ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setPreviewUri(null)}>
          <Pressable style={styles.fullscreenOverlay} onPress={() => setPreviewUri(null)}>
            <Image source={{ uri: previewUri }} style={styles.fullscreenImage} resizeMode="contain" />
            <Pressable style={styles.closePreviewBtn} onPress={() => setPreviewUri(null)}>
              <Feather name="x" size={24} color="#ffffff" />
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}

      {showDisputeReport && jobId ? (
        <ReportDisputeModal
          visible={showDisputeReport}
          onClose={() => setShowDisputeReport(false)}
          jobId={jobId}
          jobReference={localJob?.reference || (job as any)?.reference || jobId}
          service={job?.service || summary?.service || 'Service'}
          role={isTechnician ? 'technician' : 'client'}
          submitterName={viewerSide === 'TECHNICIAN' ? (account?.name || 'Technician') : (account?.name || 'Client')}
          submitterPhone={account?.phone || ''}
          clientName={isTechnician ? otherName : (account?.name || 'Client')}
          clientPhone={(isTechnician ? otherPhone : account?.phone) || ''}
          technicianName={isTechnician ? (account?.name || 'Technician') : otherName}
          technicianPhone={(isTechnician ? account?.phone : otherPhone) || ''}
          agreedPrice={lifecycle.agreedAmount ?? undefined}
          existingDispute={chatDispute}
        />
      ) : null}

      {showDisputeDetails && chatDispute ? (
        <DisputeDetailsModal
          visible={showDisputeDetails}
          onClose={() => setShowDisputeDetails(false)}
          dispute={chatDispute}
          currentRole={isTechnician ? 'technician' : 'client'}
          onOpenResponseModal={() => {
            setShowDisputeDetails(false);
            setShowDisputeReport(true);
          }}
        />
      ) : null}
    </KeyboardSpace>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { paddingHorizontal: 16, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  headerIdentity: { flex: 1, flexDirection: 'row', alignItems: 'center', minWidth: 0 },
  headerAvatarWrap: { marginLeft: 6, marginRight: 10 },
  dispatchIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dispatchCard: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 12 },
  dispatchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dispatchTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  dispatchText: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17, marginTop: 2 },
  dispatchActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  headerInfo: { flex: 1, justifyContent: 'center', minWidth: 0 },
  headerName: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  headerServicePill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, alignSelf: 'flex-start', maxWidth: '100%', marginTop: 2 },
  headerServiceText: { fontFamily: 'Inter_600SemiBold', fontSize: 10.5, flexShrink: 1 },
  headerJobStatus: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 2 },
  headerActionsRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 8 },
  headerIconBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  connectionBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  connectionText: { fontFamily: 'Inter_500Medium', fontSize: 12, flexShrink: 1 },
  bannerPadding: { paddingHorizontal: 16, paddingTop: 10 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  centerTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 16, marginTop: 12, textAlign: 'center' },
  centerText: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 6, textAlign: 'center', lineHeight: 18 },
  // The list is inverted, so 'flex-end' is the visual top: a short conversation
  // starts under the header instead of sinking to the composer.
  messageList: { flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: 16, paddingVertical: 16 },
  loadOlder: { alignItems: 'center', paddingVertical: 10 },
  loadOlderText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  dateSeparatorWrap: { alignItems: 'center', marginVertical: 10 },
  dateSeparatorPill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10 },
  dateSeparatorText: { fontFamily: 'Inter_500Medium', fontSize: 11 },
  systemWrap: { alignItems: 'center', marginVertical: 6 },
  systemBanner: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, maxWidth: '90%' },
  systemText: { fontFamily: 'Inter_500Medium', fontSize: 12, flexShrink: 1 },
  systemTime: { fontFamily: 'Inter_400Regular', fontSize: 10, marginTop: 2 },
  msgWrapper: { marginVertical: 3, maxWidth: '82%' },
  msgRight: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  msgLeft: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  chatBubble: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16 },
  bubbleMe: { borderBottomRightRadius: 4 },
  bubbleOther: { borderBottomLeftRadius: 4, borderWidth: 1 },
  bubbleText: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20 },
  hiddenText: { fontStyle: 'italic' },
  bubbleMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 3, marginTop: 3 },
  bubbleTime: { fontFamily: 'Inter_400Regular', fontSize: 10 },
  failedText: { fontFamily: 'Inter_500Medium', fontSize: 11, marginTop: 2 },
  chatPhoto: { width: 200, height: 200, borderRadius: 10 },
  chatPhotoLoading: { alignItems: 'center', justifyContent: 'center' },
  attachmentRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 160 },
  attachmentName: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  attachmentDetail: { fontFamily: 'Inter_400Regular', fontSize: 11 },
  lockedBanner: { borderTopWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  lockedBannerTop: { flexDirection: 'row', alignItems: 'center' },
  lockedIconCircle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  lockedBannerTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 13, lineHeight: 18 },
  // Buttons and the one-line box share one height; as the text grows the buttons stay on its last line.
  editBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1 },
  editTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  editText: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  inputBarEditing: { borderTopWidth: 0 },
  inputBar: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 12, paddingTop: 10, borderTopWidth: 1, gap: 8 },
  actionIconBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  textInput: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    borderWidth: 1,
    borderRadius: 21,
    paddingHorizontal: 16,
    // 10 + 20 + 10 plus the 1pt borders is exactly the 42pt button height.
    paddingTop: 10,
    paddingBottom: 10,
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: 'center',
    includeFontPadding: false,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', resize: 'none' } as object) : {}),
  },
  answerBar: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
  flex1: { flex: 1 },
  sendBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  fullscreenOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
  fullscreenImage: { width: '100%', height: '80%' },
  closePreviewBtn: { position: 'absolute', top: 48, right: 20, padding: 8 },
});
