import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { toPaymentCodeOption, type PaymentCodeOption } from '@/constants/paymentCodes';
import { fetchPaymentMethods } from '@/lib/payments-api';
import { tr } from '@/i18n';

/**
 * The payment methods administrators have enabled. They can change at any time, so
 * the list is read again whenever checkout is opened or the app comes back to the
 * front; a list already on screen stays there meanwhile.
 */
export function usePaymentMethods() {
  const [methods, setMethods] = useState<PaymentCodeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const hasMethods = useRef(false);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    if (!hasMethods.current) setLoading(true);
    try {
      const rows = await fetchPaymentMethods();
      if (request !== latest.current) return;
      hasMethods.current = rows.length > 0;
      setMethods(rows.map(toPaymentCodeOption));
      setError(null);
    } catch (cause) {
      if (request !== latest.current || hasMethods.current) return;
      setError(cause instanceof Error ? cause.message : tr().booking.hooks.methodsFailed);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
      const subscription = AppState.addEventListener('change', (next) => {
        if (next === 'active') void reload();
      });
      return () => subscription.remove();
    }, [reload]),
  );

  // An answer that arrives after checkout is closed is ignored.
  useEffect(
    () => () => {
      latest.current += 1;
    },
    [],
  );

  return { methods, loading, error, reload };
}
