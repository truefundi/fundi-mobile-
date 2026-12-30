import React, { createContext, type ReactNode, useContext, useMemo } from 'react';
import { useChat } from '@/context/ChatContext';
import { useChatRoomsState } from '@/hooks/useChatRooms';
import { useWork } from '@/context/WorkContext';
import { waitingOffers } from '@/lib/job-offers';
import { isChatOpen } from '@/lib/open-chat';

type ChatRoomsValue = ReturnType<typeof useChatRoomsState> & {
  /** Chats with something new; the tab shows this, each row its own message count. */
  unreadChats: number;
};

const ChatRoomsContext = createContext<ChatRoomsValue | undefined>(undefined);

/** One live copy of the account's chats for the list, the tab's count and the new-message notice. */
export function ChatRoomsProvider({ children }: { children: ReactNode }) {
  const rooms = useChatRoomsState();
  const { threads } = useChat();
  const { technicianOffers } = useWork();
  // One per job, as in the list: its messages, price offers and an unanswered request are the same chat.
  const unread = new Set<string>();
  for (const { room, unreadCount } of rooms.summaries) if (unreadCount) unread.add(room.jobId);
  for (const { id, jobId, unreadCount } of threads) {
    if (jobId && unreadCount && !isChatOpen({ id, jobId })) unread.add(jobId);
  }
  for (const offer of waitingOffers(technicianOffers)) unread.add(offer.job.id);
  const state = { ...rooms, unreadChats: unread.size };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo(() => state, Object.values(state));
  return <ChatRoomsContext.Provider value={value}>{children}</ChatRoomsContext.Provider>;
}

export function useChatRooms(): ChatRoomsValue {
  const context = useContext(ChatRoomsContext);
  if (!context) throw new Error('useChatRooms must be used inside ChatRoomsProvider');
  return context;
}

/** "3", or "99+" when there are more or not all of them were counted. */
export function unreadLabel(count: number, capped: boolean): string | null {
  if (count <= 0) return null;
  return capped || count > 99 ? '99+' : String(count);
}
