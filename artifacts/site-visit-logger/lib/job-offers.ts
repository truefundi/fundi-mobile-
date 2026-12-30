import type { BackendChatRoom } from '@/lib/chat-rooms-api';
import type { TechnicianOfferItem } from '@/lib/jobs-api';

/**
 * Requests as a technician sees them. Sending the same request again keeps the
 * job and adds an offer to it, so only the newest offer of a job counts: an
 * expired one is replaced by the resent one everywhere.
 */

export type OfferState = 'waiting' | 'expired' | 'cancelled' | 'declined' | 'answered';

const timeOf = (iso?: string | null) => (iso ? Date.parse(iso) || 0 : 0);

const isNewer = (a: TechnicianOfferItem, b: TechnicianOfferItem) =>
  a.round !== b.round ? a.round > b.round : timeOf(a.offeredAt) > timeOf(b.offeredAt);

export function offerState(offer: TechnicianOfferItem, now = Date.now()): OfferState {
  switch (offer.status) {
    case 'OFFERED':
      return offer.expiresAt && timeOf(offer.expiresAt) <= now ? 'expired' : 'waiting';
    case 'EXPIRED':
      return 'expired';
    case 'CANCELLED':
      return 'cancelled';
    case 'REJECTED':
      return 'declined';
    default:
      return 'answered';
  }
}

/** The newest offer of each job, by job id. */
export function latestOffers(offers: TechnicianOfferItem[]): Map<string, TechnicianOfferItem> {
  const latest = new Map<string, TechnicianOfferItem>();
  for (const offer of offers) {
    const known = latest.get(offer.job.id);
    if (!known || isNewer(offer, known)) latest.set(offer.job.id, offer);
  }
  return latest;
}

export function waitingOffers(offers: TechnicianOfferItem[], now = Date.now()): TechnicianOfferItem[] {
  return [...latestOffers(offers).values()].filter((offer) => offerState(offer, now) === 'waiting');
}

/** The newest offer of the job that one of these ids (job or offer) belongs to. */
export function offerForIds(
  offers: TechnicianOfferItem[],
  ids: Array<string | undefined>,
): TechnicianOfferItem | undefined {
  const match = offers.find((offer) => ids.includes(offer.job.id) || ids.includes(offer.id));
  return match && latestOffers(offers).get(match.job.id);
}

/**
 * The fresh list, keeping offers that ran out a moment ago: the API leaves
 * them out until it has marked them as expired.
 */
export function mergeOffers(
  previous: TechnicianOfferItem[],
  fresh: TechnicianOfferItem[],
  now = Date.now(),
): TechnicianOfferItem[] {
  const ids = new Set(fresh.map((offer) => offer.id));
  const lapsed = previous.filter(
    (offer) => !ids.has(offer.id) && offer.status === 'OFFERED' && offerState(offer, now) === 'expired',
  );
  return lapsed.length ? [...fresh, ...lapsed] : fresh;
}

/** The room is only history: a new request for its job has to be answered first. */
export function isRoomOver(room: BackendChatRoom): boolean {
  return room.status !== 'ACTIVE' || Boolean(room.assignment.endedAt);
}
