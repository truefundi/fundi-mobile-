import { useCallback, useEffect, useState } from 'react';
import { toPaymentCodeOption, type PaymentCodeOption } from '@/constants/paymentCodes';
import { fetchPaymentMethods } from '@/lib/payments-api';
import { tr } from '@/i18n';

export function usePaymentMethods() {
  const [methods, setMethods] = useState<PaymentCodeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void fetchPaymentMethods()
      .then((rows) => {
        if (active) setMethods(rows.map(toPaymentCodeOption));
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : tr().booking.hooks.methodsFailed);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);
  return { methods, loading, error, reload };
}
