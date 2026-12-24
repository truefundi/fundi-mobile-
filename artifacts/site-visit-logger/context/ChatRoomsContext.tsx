import React, { createContext, type ReactNode, useContext, useMemo } from 'react';
import { useChat } from '@/context/ChatContext';
import { useChatRoomsState } from '@/hooks/useChatRooms';
import { isChatOpen } from '@/lib/open-chat';

type ChatRoomsValue = ReturnType<typeof useChatRoomsState>;

const ChatRoomsContext = createContext<ChatRoomsValue | undefined>(undefined);

/** One live copy of the account's chats for the list, the tab's count and the new-message notice. */
export function ChatRoomsProvider({ children }: { children: ReactNode }) {
  const rooms = useChatRoomsState();
  // Price offers count as messages.
  const { threads } = useChat();
  const offers = threads.reduce(
    (sum, thread) => sum + (isChatOpen({ id: thread.id, jobId: thread.jobId ?? '' }) ? 0 : thread.unreadCount ?? 0),
    0,
  );
  const state = { ...rooms, totalUnread: rooms.totalUnread + offers };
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
