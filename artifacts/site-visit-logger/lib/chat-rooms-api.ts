import { tr } from '@/i18n';
import { apiRequest, apiUpload } from '@/lib/api';

/**
 * Client for the job chat endpoints (`/api/v1/chat/rooms`).
 *
 * Job chat is the general messaging channel between a customer and the
 * technician currently assigned to a job. It is intentionally separate from
 * the structured price negotiation in `/api/v1/conversations`
 * (see `lib/conversations-api.ts`).
 *
 * Types mirror `ChatService.roomResponse` / `ChatService.messageResponse` in
 * the backend. Every function throws on failure so callers can surface
 * loading, error and retry states instead of silently rendering empty data.
 */

export type ChatRoomStatus = 'ACTIVE' | 'DISABLED' | 'COMPLETED';
export type ChatMemberRole = 'CUSTOMER' | 'TECHNICIAN' | 'ADMIN';
export type ChatSenderRole = 'CUSTOMER' | 'TECHNICIAN' | 'ADMIN' | 'SYSTEM';
export type ChatMessageType = 'TEXT' | 'VOICE_NOTE' | 'FILE' | 'IMAGE' | 'VIDEO' | 'LOCATION' | 'CONTACT' | 'SYSTEM';
export type ChatMediaType = Exclude<ChatMessageType, 'TEXT' | 'LOCATION' | 'CONTACT' | 'SYSTEM'>;

/** Job statuses in which the backend accepts new chat messages. */
export const CHAT_WRITABLE_JOB_STATUSES = ['ASSIGNED', 'PAUSED'] as const;
export const CHAT_TEXT_MAX_LENGTH = 4000;

export interface ChatParticipant {
  id: string;
  fullName: string;
}

import type { WorkStatus } from '@/lib/jobs-api';
import { Platform } from 'react-native';

export interface ChatRoomJobSummary {
  id: string;
  status: string;
  cooperationStatus: string;
  description: string;
  service: string | null;
  customer: ChatParticipant;
  technician: ChatParticipant | null;
  workStatus?: WorkStatus;
  workStatusReason?: string | null;
  completionConfirmationDueAt?: string | null;
}

export interface ChatRoomMember {
  userId: string;
  role: ChatMemberRole;
  blockedAt: string | null;
}

export interface BackendChatRoom {
  id: string;
  jobId: string;
  status: ChatRoomStatus;
  disabledAt: string | null;
  disabledReason: string | null;
  createdAt: string;
  updatedAt: string;
  job: ChatRoomJobSummary;
  assignment: { id: string; endedAt: string | null };
  members: ChatRoomMember[];
  currentMember?: { blockedAt: string | null; archivedAt: string | null };
}

export interface ChatReadReceipt {
  userId: string;
  readAt: string;
}

export type ChatLocationPayload = { latitude: number; longitude: number; name?: string | null; address?: string | null };
export type ChatContactPayload = { name: string; phoneNumbers: string[] };

/** The message another one answers, as shown above it. */
export interface ChatReplyPreview {
  id: string;
  senderId: string | null;
  senderRole: ChatSenderRole;
  type: ChatMessageType;
  text: string | null;
  fileName: string | null;
  isHidden: boolean;
}

export interface ChatReaction {
  userId: string;
  emoji: string;
}

export interface BackendChatMessage {
  id: string;
  roomId: string;
  senderId: string | null;
  senderRole: ChatSenderRole;
  type: ChatMessageType;
  text: string | null;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  durationSeconds: number | null;
  downloadUrl: string | null;
  downloadPath: string | null;
  isTombstone: boolean;
  isBlocked: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  readBy: ChatReadReceipt[];
  readByOtherSide: boolean;
  readByViewer: boolean;
  // Missing from servers that have not been updated yet.
  /** When it reached the other person's phone. */
  deliveredAt?: string | null;
  /** Voice notes: how loud each part is, 0 to 100. */
  waveform?: number[];
  payload?: ChatLocationPayload | ChatContactPayload | null;
  replyTo?: ChatReplyPreview | null;
  reactions?: ChatReaction[];
}

/**
 * A message from the live connection, seen by this account. It is sent once to
 * everybody, written for whoever caused it, so who read it is worked out again.
 */
export function forViewer(message: BackendChatMessage, viewerId?: string): BackendChatMessage {
  return {
    ...message,
    readByOtherSide: message.readBy.some((r) => r.userId !== message.senderId && r.userId !== viewerId),
    readByViewer: message.readBy.some((r) => r.userId === viewerId),
  };
}

export type ReceiptState = 'sent' | 'delivered' | 'seen';

/** One tick, two ticks or two coloured ticks. */
export function receiptOf(message: Pick<BackendChatMessage, 'readByOtherSide' | 'deliveredAt'>): ReceiptState {
  return message.readByOtherSide ? 'seen' : message.deliveredAt ? 'delivered' : 'sent';
}

export interface ChatMessagePage {
  items: BackendChatMessage[];
  nextCursor: string | null;
}

export interface ChatReadResult {
  userId: string;
  messageId: string;
  readAt: string;
  count: number;
}

const ROOMS = '/api/v1/chat/rooms';

export function listChatRooms(): Promise<BackendChatRoom[]> {
  return apiRequest<BackendChatRoom[]>(ROOMS, { authenticated: true });
}

export function getChatRoom(roomId: string): Promise<BackendChatRoom> {
  return apiRequest<BackendChatRoom>(`${ROOMS}/${roomId}`, { authenticated: true });
}

/** Returns one page of messages, newest first (backend order). */
export function listChatRoomMessages(
  roomId: string,
  limit = 50,
  beforeMessageId?: string,
): Promise<ChatMessagePage> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (beforeMessageId) query.append('beforeMessageId', beforeMessageId);
  return apiRequest<ChatMessagePage>(`${ROOMS}/${roomId}/messages?${query.toString()}`, {
    authenticated: true,
  });
}

const post = <T,>(path: string, body: unknown): Promise<T> =>
  apiRequest<T>(`${ROOMS}/${path}`, { method: 'POST', authenticated: true, body });

export function sendChatRoomText(roomId: string, text: string, replyToMessageId?: string): Promise<BackendChatMessage> {
  return post(`${roomId}/messages`, { text, replyToMessageId });
}

export function sendChatRoomLocation(
  roomId: string,
  place: ChatLocationPayload,
  replyToMessageId?: string,
): Promise<BackendChatMessage> {
  return post(`${roomId}/messages/location`, {
    latitude: place.latitude,
    longitude: place.longitude,
    name: place.name?.slice(0, 120) || undefined,
    address: place.address?.slice(0, 300) || undefined,
    replyToMessageId,
  });
}

export function sendChatRoomContact(
  roomId: string,
  contact: ChatContactPayload,
  replyToMessageId?: string,
): Promise<BackendChatMessage> {
  return post(`${roomId}/messages/contact`, { ...contact, replyToMessageId });
}

/** Tells the sender their messages, up to this one, reached this phone. */
export function markChatRoomDelivered(roomId: string, messageId: string): Promise<unknown> {
  return post(`${roomId}/delivered`, { messageId });
}

/** Sets the caller's reaction to a message; null takes it back. */
export function reactToChatMessage(roomId: string, messageId: string, emoji: string | null): Promise<BackendChatMessage> {
  return apiRequest<BackendChatMessage>(`${ROOMS}/${roomId}/messages/${messageId}/reaction`, {
    method: emoji ? 'PUT' : 'DELETE',
    authenticated: true,
    ...(emoji ? { body: { emoji } } : {}),
  });
}

/** Deletes the caller's own message for both sides. The API refuses once it was seen. */
export function deleteChatMessage(roomId: string, messageId: string): Promise<BackendChatMessage> {
  return apiRequest<BackendChatMessage>(`${ROOMS}/${roomId}/messages/${messageId}`, {
    method: 'DELETE',
    authenticated: true,
  });
}

/** Removes any message from the caller's own view only. */
export function hideChatMessage(roomId: string, messageId: string): Promise<unknown> {
  return post(`${roomId}/messages/${messageId}/hide`, {});
}

/** Changes the text of the caller's own message, for 15 minutes after it was sent. */
export function editChatRoomText(roomId: string, messageId: string, text: string): Promise<BackendChatMessage> {
  return apiRequest<BackendChatMessage>(`${ROOMS}/${roomId}/messages/${messageId}`, {
    method: 'PATCH',
    authenticated: true,
    body: { text },
  });
}

export async function sendChatRoomMedia(
  roomId: string,
  type: ChatMediaType,
  file: { uri: string; name?: string; mimeType?: string },
  durationSeconds?: number,
  replyToMessageId?: string,
): Promise<BackendChatMessage> {
  const formData = new FormData();
  formData.append('type', type);
  if (replyToMessageId) formData.append('replyToMessageId', replyToMessageId);
  if (durationSeconds) formData.append('durationSeconds', String(durationSeconds));
  const name = file.name || `upload_${Date.now()}`;
  const mimeType =
    file.mimeType ||
    (type === 'IMAGE' ? 'image/jpeg' : type === 'VIDEO' ? 'video/mp4' : 'application/octet-stream');
  if (Platform.OS === 'web') {
    // A browser form needs the file's bytes; the { uri } shorthand only works on a phone.
    const response = await fetch(file.uri);
    if (!response.ok) throw new Error(tr().chat.attachmentUnreadable);
    const blob = await response.blob();
    formData.append('file', new Blob([blob], { type: file.mimeType || blob.type || mimeType }), name);
  } else {
    formData.append('file', { uri: file.uri, name, type: mimeType } as unknown as Blob);
  }
  return apiUpload<BackendChatMessage>(`${ROOMS}/${roomId}/messages/media`, formData);
}

export function markChatRoomRead(roomId: string, messageId: string): Promise<ChatReadResult> {
  return apiRequest<ChatReadResult>(`${ROOMS}/${roomId}/read`, {
    method: 'POST',
    authenticated: true,
    body: { messageId },
  });
}

// ── Job actions scoped to the room's current assignment ───────────────────
// Each returns the updated job (shape of `BackendJob` in lib/jobs-api.ts),
// except a technician cancellation, which returns `{ message }` because it
// goes to administrator review.

/** A work status the caller can set (the client only confirms COMPLETED). */
export type WorkStatusValue = 'HEADING_TO_LOCATION' | 'ARRIVED' | 'IN_PROGRESS' | 'ON_HOLD' | 'COMPLETED';

/** Confirms cooperation for the caller's side (after the price is agreed). */
export function confirmRoomCooperation<T = unknown>(roomId: string): Promise<T> {
  return apiRequest<T>(`${ROOMS}/${roomId}/cooperation/confirm`, { method: 'POST', authenticated: true });
}

/** Pulls out of the assignment. Allowed for either side before mutual cooperation confirmation. */
export function denyRoomPartnership<T = unknown>(roomId: string, reason: string): Promise<T> {
  return apiRequest<T>(`${ROOMS}/${roomId}/cooperation/deny`, {
    method: 'POST',
    authenticated: true,
    body: { reason },
  });
}

/** Customer: cancels the job immediately. Technician: submits a cancellation for admin review. */
export function cancelJobFromRoom<T = unknown>(roomId: string, reason: string): Promise<T> {
  return apiRequest<T>(`${ROOMS}/${roomId}/cancel`, {
    method: 'POST',
    authenticated: true,
    body: { reason },
  });
}

/**
 * Moves the job's work status. The technician walks it along (on the way,
 * arrived, working, on hold with a reason, finished); the client only confirms
 * COMPLETED once the technician has marked it finished.
 */
export function updateRoomWorkStatus<T = unknown>(roomId: string, status: WorkStatusValue, reason?: string): Promise<T> {
  return apiRequest<T>(`${ROOMS}/${roomId}/status`, {
    method: 'PATCH',
    authenticated: true,
    body: { status, ...(reason ? { reason } : {}) },
  });
}

/** Whether the backend would accept a new message in this room right now. */
export function isChatRoomWritable(room: BackendChatRoom): boolean {
  return (
    room.status === 'ACTIVE' &&
    !room.assignment.endedAt &&
    !room.currentMember?.blockedAt &&
    (CHAT_WRITABLE_JOB_STATUSES as readonly string[]).includes(room.job.status)
  );
}

/** Picks the room for the job's current assignment, falling back to the newest one. */
export function pickRoomForJob(rooms: BackendChatRoom[], jobId: string): BackendChatRoom | undefined {
  const forJob = rooms
    .filter((room) => room.jobId === jobId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return forJob.find((room) => !room.assignment.endedAt && room.status === 'ACTIVE') ?? forJob[0];
}

/** What the API writes in the chat when the work status changes, with the wording for each side. */
const WORK_NOTES = {
  'The technician is on the way.': 'onTheWay',
  'The technician has arrived.': 'arrived',
  'The technician started working.': 'started',
  'The technician resumed the work.': 'resumed',
  'The technician put the work on hold.': 'onHold',
  'The technician marked the job as finished.': 'finished',
  'The client confirmed the job is done.': 'confirmed',
} as const;
const ON_HOLD_BECAUSE = 'The technician put the work on hold: ';

/**
 * A note the API wrote, in the reader's language and from their side: the
 * technician reads "Started working", the client "The technician started working".
 * Notes it does not know are shown as they came.
 */
export function chatNoteText(text: string, side: 'CUSTOMER' | 'TECHNICIAN'): string {
  const notes = side === 'TECHNICIAN' ? tr().chat.workNotesTechnician : tr().chat.workNotesClient;
  if (text.startsWith(ON_HOLD_BECAUSE)) return notes.onHoldBecause(text.slice(ON_HOLD_BECAUSE.length));
  const known = WORK_NOTES[text as keyof typeof WORK_NOTES];
  return known ? notes[known] : text;
}

/** The answered message in a few words. */
export function describeReply(reply: ChatReplyPreview): string {
  if (reply.isHidden) return tr().chat.previewDeleted;
  return describeChatMessage({ ...reply, isTombstone: false, isBlocked: false });
}

/** Short human-readable preview for a message, used in lists and notifications. */
export function describeChatMessage(
  message: Pick<BackendChatMessage, 'type' | 'text' | 'fileName' | 'isTombstone' | 'isBlocked'>,
  side: 'CUSTOMER' | 'TECHNICIAN' = 'CUSTOMER',
): string {
  const text = tr().chat;
  if (message.isTombstone) return text.previewDeleted;
  if (message.isBlocked) return text.previewRemoved;
  switch (message.type) {
    case 'IMAGE':
      return text.photo;
    case 'VIDEO':
      return text.video;
    case 'VOICE_NOTE':
      return text.voiceNote;
    case 'FILE':
      return message.fileName ? `${text.document} · ${message.fileName}` : text.document;
    // The first line of their text is the place's or the person's name.
    case 'LOCATION':
      return text.location;
    case 'CONTACT':
      return `${text.contact} · ${message.text?.split('\n')[0] ?? ''}`;
    case 'SYSTEM':
      return message.text?.trim() ? chatNoteText(message.text.trim(), side) : text.message;
    default:
      return message.text?.trim() || text.message;
  }
}
