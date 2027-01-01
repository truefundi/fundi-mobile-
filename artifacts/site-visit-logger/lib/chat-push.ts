import type { Notification } from 'expo-notifications';

/**
 * The chat message a phone alert is about, or null for any other alert. These
 * alerts change nothing in the notification list, the jobs or the requests.
 */
export function chatPush(notification: Notification): { roomId: string; messageId?: string } | null {
  const data = notification.request.content.data as Record<string, unknown> | undefined;
  if (data?.type !== 'CONVERSATION_MESSAGE' || typeof data.roomId !== 'string') return null;
  return { roomId: data.roomId, messageId: typeof data.messageId === 'string' ? data.messageId : undefined };
}
