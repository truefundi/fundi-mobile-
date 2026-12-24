import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import type { Job } from '@/constants/jobs';
import { jobStep } from '@/lib/job-summary';

const storageKey = (accountId: string) => `@fundi/jobs-seen/${accountId}`;

/** The step each job stood at when the user last opened it; null until it is loaded. */
let seen: Record<string, string> | null = null;
let owner: string | null = null;
const listeners = new Set<() => void>();

function commit(next: Record<string, string>) {
  seen = next;
  if (owner) void AsyncStorage.setItem(storageKey(owner), JSON.stringify(next)).catch(() => undefined);
  listeners.forEach((listener) => listener());
}

function load(accountId: string) {
  if (owner === accountId) return;
  owner = accountId;
  seen = null;
  AsyncStorage.getItem(storageKey(accountId))
    .then((raw) => (raw ? (JSON.parse(raw) as Record<string, string>) : {}))
    .catch(() => ({}))
    .then((stored) => {
      if (owner !== accountId) return;
      seen = stored;
      listeners.forEach((listener) => listener());
    });
}

/** The user has looked at this job: whatever step it is at now is no longer news. */
export function markJobSeen(jobId: string) {
  if (!seen || !(jobId in seen)) return;
  const { [jobId]: _opened, ...rest } = seen;
  commit(rest);
}

/**
 * Which jobs in a list changed step since the user last opened them. A job met
 * for the first time is taken as seen, so nothing is flagged on first use.
 */
export function useJobUpdates(accountId: string | undefined, jobs: Job[]) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const listener = () => redraw((value) => value + 1);
    listeners.add(listener);
    if (accountId) load(accountId);
    return () => {
      listeners.delete(listener);
    };
  }, [accountId]);

  const known = seen;
  useEffect(() => {
    if (!known) return;
    const unmet = jobs.filter((job) => !(job.id in known));
    if (unmet.length) commit({ ...known, ...Object.fromEntries(unmet.map((job) => [job.id, jobStep(job)])) });
  }, [jobs, known]);

  return useCallback(
    (job: Job) => Boolean(known && job.id in known && known[job.id] !== jobStep(job)),
    [known],
  );
}
