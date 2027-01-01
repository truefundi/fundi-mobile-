import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { MarketplaceTechnician } from '@/constants/technicians';
import { resolveServiceCategoryId } from '@/lib/categories-api';
import { acquireEventsSocket, isEventsSocketConnected, onAppEvent, watchTechnicians } from '@/lib/events-socket';
import {
  previewMatchingTechnicians,
  previewMatchingTechniciansByLocationName,
  type MatchingTechnicianItem,
} from '@/lib/jobs-api';
import { fetchAllPublicTechnicians } from '@/lib/technicians-api';

/** Safety refresh while changes arrive live, and the pace without a live connection. */
const LIVE_REFRESH_MS = 60_000;
const OFFLINE_REFRESH_MS = 15_000;
/** Several changes at once make one refresh; the spread keeps phones from all asking together. */
const CHANGE_DELAY_MS = 300;
const CHANGE_SPREAD_MS = 700;

type Query = {
  service?: string;
  categoryHint?: string;
  latitude?: number;
  longitude?: number;
  locationLabel?: string;
};

type Lists = {
  /** Online technicians who can take this job; null when the API could not say. */
  online: MatchingTechnicianItem[] | null;
  /** Offline ones, who can still be sent the two-hour request. */
  offline: MatchingTechnicianItem[];
  /** Everyone online, with ratings and finished jobs. */
  everyone: MarketplaceTechnician[];
};

const NOTHING: Lists = { online: null, offline: [], everyone: [] };

const isOffline = (match: MatchingTechnicianItem) => match.availabilityStatus === 'OFFLINE';

/**
 * The technicians a request can go to, kept current while the list is on
 * screen: the server says when somebody turns their availability on or off.
 */
export function useMatchingTechnicians({ service, categoryHint, latitude, longitude, locationLabel }: Query) {
  const [lists, setLists] = useState<Lists>(NOTHING);
  const [loading, setLoading] = useState(true);
  const [live, setLive] = useState(false);
  const [categoryId, setCategoryId] = useState<string>();
  /** Only the newest load counts; raised by a change too, as an older answer may miss it. */
  const turn = useRef(0);
  const everyone = useRef<MarketplaceTechnician[] | null>(null);
  const loaded = useRef(false);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    const current = () => mine === turn.current;
    const hasPlace = latitude !== undefined && longitude !== undefined;

    const askMatches = async (): Promise<MatchingTechnicianItem[] | null> => {
      if (!service || (!hasPlace && !locationLabel?.trim())) return null;
      const id = await resolveServiceCategoryId(service, categoryHint);
      if (current()) setCategoryId(id);
      return hasPlace
        ? previewMatchingTechnicians(id, latitude, longitude, { includeOffline: true })
        : previewMatchingTechniciansByLocationName(id, locationLabel!);
    };
    // Ratings barely change, so everyone is asked for again only when somebody new turned up.
    const askEveryone = async () => {
      const known = await fetchAllPublicTechnicians();
      everyone.current = known;
      return known;
    };

    const first = !loaded.current;
    const [matches, known] = await Promise.allSettled([
      askMatches(),
      first ? askEveryone() : Promise.resolve(everyone.current),
    ]);
    if (!current()) return;
    if (matches.status === 'rejected') {
      console.warn('Could not load eligible technicians:', matches.reason);
      // A failed refresh keeps the list that is on screen.
      if (!first) return;
    }
    const answer = matches.status === 'fulfilled' ? matches.value : null;
    let people = known.status === 'fulfilled' ? known.value : null;
    if (!first) {
      const ids = new Set(people?.map((person) => person.id));
      if (!answer || !people || answer.some((match) => !isOffline(match) && !ids.has(match.technicianId))) {
        people = await askEveryone().catch(() => people);
        if (!current()) return;
      }
    }
    loaded.current = true;
    setLists({
      online: answer?.filter((match) => !isOffline(match)) ?? null,
      offline: answer?.filter(isOffline) ?? [],
      everyone: people ?? [],
    });
    setLoading(false);
  }, [service, categoryHint, latitude, longitude, locationLabel]);

  /** Starts over, showing the list as loading. */
  const reload = useCallback(() => {
    loaded.current = false;
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    reload();
    return () => {
      turn.current += 1;
    };
  }, [reload]);

  useEffect(() => {
    let changed: ReturnType<typeof setTimeout> | undefined;
    const refreshSoon = () => {
      clearTimeout(changed);
      changed = setTimeout(() => void load(), CHANGE_DELAY_MS + Math.random() * CHANGE_SPREAD_MS);
    };
    const release = acquireEventsSocket();
    const unwatch = categoryId ? watchTechnicians(categoryId) : undefined;
    setLive(isEventsSocketConnected());

    const offChange = onAppEvent(
      'technicians:availability',
      (change: { technicianId?: string; available?: boolean }) => {
        turn.current += 1;
        if (change?.available === false) {
          // Gone at once; the refresh then lists them with the offline ones.
          setLists((now) => ({
            ...now,
            online: now.online?.filter((match) => match.technicianId !== change.technicianId) ?? null,
            everyone: now.online ? now.everyone : now.everyone.filter((person) => person.id !== change.technicianId),
          }));
        }
        refreshSoon();
      },
    );
    // Whatever changed while the connection was down was missed.
    const offConnect = onAppEvent('connect', () => {
      setLive(true);
      if (loaded.current) refreshSoon();
    });
    const offDisconnect = onAppEvent('disconnect', () => setLive(false));
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active' && loaded.current) refreshSoon();
    });
    return () => {
      clearTimeout(changed);
      unwatch?.();
      offChange();
      offConnect();
      offDisconnect();
      appState.remove();
      release();
    };
  }, [load, categoryId]);

  useEffect(() => {
    const timer = setInterval(
      () => {
        if (loaded.current && AppState.currentState === 'active') void load();
      },
      live ? LIVE_REFRESH_MS : OFFLINE_REFRESH_MS,
    );
    return () => clearInterval(timer);
  }, [load, live]);

  return { ...lists, loading, live, reload };
}
