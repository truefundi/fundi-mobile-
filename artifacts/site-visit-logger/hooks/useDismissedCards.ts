import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import type { Job } from '@/constants/jobs';
import type { JobSummary } from '@/lib/job-summary';

const key = (accountId: string) => `@fundi/home-dismissed/${accountId}`;

/**
 * Which step a card stood at when it was removed. Built from the job's status
 * and tracker, not the (translated) label, so changing language keeps it removed
 * while a new step for the client brings it back.
 */
export function cardStep(job: Job, summary: JobSummary): string {
  return `${job.status}|${summary.tone}|${summary.stepsDone}`;
}

/**
 * Cards removed from Home's "Needs you" deck, per account on this phone. Only the
 * card goes: the request stays in Activity, and the card returns once the request
 * moves to a step that needs the client again.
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
    (cards: Array<{ job: Job; summary: JobSummary }>) => {
      setDismissed((current) => {
        const next = { ...current };
        for (const { job, summary } of cards) next[job.id] = cardStep(job, summary);
        if (accountId) void AsyncStorage.setItem(key(accountId), JSON.stringify(next)).catch(() => undefined);
        return next;
      });
    },
    [accountId],
  );

  const isDismissed = useCallback(
    (job: Job, summary: JobSummary) => dismissed[job.id] === cardStep(job, summary),
    [dismissed],
  );

  return { isDismissed, dismiss };
}
