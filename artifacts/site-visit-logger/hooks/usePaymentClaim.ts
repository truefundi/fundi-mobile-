import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiRequestError } from '@/lib/api';
import {
  fetchMyPaymentClaims,
  submitPaymentClaim,
  type PaymentClaim,
  type SubmitPaymentClaimInput,
} from '@/lib/payments-api';
import { formatBookingFee } from '@/constants/jobs';
import type { PickedFile } from '@/lib/media-source';
import { deleteRequestMedia, keptRequestMedia, persistRequestMedia } from '@/lib/requestMedia';
import { tr } from '@/i18n';

const POLL_MS = 10_000;
const storageKey = (requestId: string) => `fundi.paymentClaim.${requestId}`;
const screenshotKey = (requestId: string) => `fundi.paymentScreenshot.${requestId}`;

/**
 * The "I have paid" claim for one request. The claim id is kept on the phone,
 * so leaving checkout and coming back picks the same claim up again, and a
 * pending claim is checked every few seconds until an admin answers.
 */
export function usePaymentClaim(requestId: string | undefined) {
  const [claim, setClaim] = useState<PaymentClaim | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** What the API says the fee is when the claimed amount did not match. */
  const [expectedAmount, setExpectedAmount] = useState<number | null>(null);
  const claimIdRef = useRef<string | null>(null);
  const submittingRef = useRef(false);
  /** The optional payment screenshot, kept on this phone until it is sent with the claim. */
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const screenshotRef = useRef<string | null>(null);

  /** Saves the picture in place of the previous one; null removes it. */
  const attachScreenshot = useCallback(
    async (file: PickedFile | null) => {
      const saved = file ? ((await persistRequestMedia([file]))[0] ?? null) : null;
      const previous = screenshotRef.current;
      screenshotRef.current = saved;
      setScreenshot(saved);
      if (requestId) {
        const key = screenshotKey(requestId);
        await (saved ? AsyncStorage.setItem(key, saved) : AsyncStorage.removeItem(key)).catch(() => undefined);
      }
      if (previous) await deleteRequestMedia([previous]).catch(() => undefined);
    },
    [requestId],
  );

  useEffect(() => {
    if (!requestId) return;
    let cancelled = false;
    AsyncStorage.getItem(screenshotKey(requestId))
      .then((uri) => keptRequestMedia([uri ?? undefined]))
      .then(([uri]) => {
        if (cancelled || !uri || screenshotRef.current) return;
        screenshotRef.current = uri;
        setScreenshot(uri);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [requestId]);

  const refresh = useCallback(async () => {
    const id = claimIdRef.current;
    if (!id) return;
    setChecking(true);
    try {
      const found = (await fetchMyPaymentClaims()).find((row) => row.id === id);
      if (found) setClaim(found);
      else {
        // The claim is gone (an admin deleted it): start over.
        claimIdRef.current = null;
        setClaim(null);
        if (requestId) await AsyncStorage.removeItem(storageKey(requestId)).catch(() => undefined);
      }
    } catch {
      // Keep showing the last known state; the next check will try again.
    } finally {
      setChecking(false);
    }
  }, [requestId]);

  // Pick up a claim made earlier for this request.
  useEffect(() => {
    if (!requestId) return;
    let cancelled = false;
    AsyncStorage.getItem(storageKey(requestId))
      .then((id) => {
        if (cancelled || !id) return;
        claimIdRef.current = id;
        return refresh();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [requestId, refresh]);

  // While an admin has not answered, keep checking.
  useEffect(() => {
    if (claim?.status !== 'PENDING') return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [claim?.status, refresh]);

  const submit = useCallback(
    async (input: Omit<SubmitPaymentClaimInput, 'screenshotUri'>): Promise<PaymentClaim | null> => {
      if (submittingRef.current) return null;
      submittingRef.current = true;
      setSubmitting(true);
      setError(null);
      // The fee the API last asked for stays: it is the amount being reported now.
      try {
        // Left out if it is no longer on this phone: the claim matters more.
        const [screenshotUri] = await keptRequestMedia([screenshotRef.current ?? undefined]);
        const created = await submitPaymentClaim({ ...input, screenshotUri });
        claimIdRef.current = created.id;
        setClaim(created);
        if (requestId) await AsyncStorage.setItem(storageKey(requestId), created.id).catch(() => undefined);
        return created;
      } catch (err) {
        const existingClaimId = err instanceof ApiRequestError ? err.details?.existingClaimId : undefined;
        if (typeof existingClaimId === 'string') {
          // Already reported: follow the claim Fundi is checking.
          claimIdRef.current = existingClaimId;
          if (requestId) await AsyncStorage.setItem(storageKey(requestId), existingClaimId).catch(() => undefined);
          await refresh();
          return null;
        }
        if (err instanceof ApiRequestError && typeof err.details?.expectedAmount === 'number') {
          const expected = err.details.expectedAmount;
          setExpectedAmount(expected);
          setError(tr().booking.hooks.feeChanged(formatBookingFee(expected)));
        } else {
          setError(err instanceof Error ? err.message : tr().booking.payment.reportFailed);
        }
        return null;
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [requestId, refresh],
  );

  /** Forget the claim, e.g. after a rejection or once the job is created. */
  const clear = useCallback(async () => {
    claimIdRef.current = null;
    setClaim(null);
    setError(null);
    setExpectedAmount(null);
    if (requestId) await AsyncStorage.removeItem(storageKey(requestId)).catch(() => undefined);
    await attachScreenshot(null);
  }, [requestId, attachScreenshot]);

  return { claim, submit, submitting, refresh, checking, clear, error, expectedAmount, screenshot, attachScreenshot };
}
