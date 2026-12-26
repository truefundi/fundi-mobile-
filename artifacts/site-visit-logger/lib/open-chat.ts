/**
 * Which chat is on screen. A message for it is read as it arrives, so it is
 * neither announced nor counted as unread.
 */
let openIds: string[] = [];

/** Called by the chat screen while it is in front, with the ids it may be known by (job, room). */
export function setOpenChat(ids: Array<string | undefined>): () => void {
  const mine = ids.filter((id): id is string => Boolean(id));
  openIds = mine;
  return () => {
    if (openIds === mine) openIds = [];
  };
}

export function isChatOpen(room: { id: string; jobId: string }): boolean {
  return openIds.includes(room.id) || openIds.includes(room.jobId);
}
