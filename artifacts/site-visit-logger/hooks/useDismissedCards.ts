import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import type { Job } from '@/constants/jobs';
import { jobStep } from '@/lib/job-summary';

const key = (accountId: string) => `@fundi/home-dismissed/${accountId}`;

/**
 * Cards removed from Home, per account on this phone. Only the card goes: the
 * request stays in Activity, and the card returns with the next status update.
 */
export function useDismissedCards(accountId: string | undefined) {
  const [dismissed, setDismissed] = useState<Record<string, string>>({});

  useEffect(() => {
    setDismissed({});
    if (!accountId) return;
    let active = true;
    AsyncStorage.getItem(key(accountId))
      .then((raw) => {
        if (active && raw) setDismissed(JSON.parse(raw) as Record<string, string>);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [accountId]);

  const dismiss = useCallback(
    (cards: Array<{ id: string; step: string }>) => {
      setDismissed((current) => {
        const next = { ...current };
        for (const { id, step } of cards) next[id] = step;
        if (accountId) void AsyncStorage.setItem(key(accountId), JSON.stringify(next)).catch(() => undefined);
        return next;
      });
    },
    [accountId],
  );

  /** For cards that are not one job: `step` is whatever should bring the card back when it changes. */
  const isCardDismissed = useCallback((id: string, step: string) => dismissed[id] === step, [dismissed]);
  const isDismissed = useCallback((job: Job) => isCardDismissed(job.id, jobStep(job)), [isCardDismissed]);
  const dismissJobs = useCallback(
    (jobs: Job[]) => dismiss(jobs.map((job) => ({ id: job.id, step: jobStep(job) }))),
    [dismiss],
  );

  return { isDismissed, dismissJobs, isCardDismissed, dismissCard: (id: string, step: string) => dismiss([{ id, step }]) };
}
