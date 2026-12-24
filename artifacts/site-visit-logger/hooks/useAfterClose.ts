import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';

/** Longest wait for iOS to report the modal closed, in case it never does. */
const CLOSE_TIMEOUT_MS = 1000;

/**
 * For a modal whose buttons open something else on top (camera, gallery,
 * another sheet). iOS cannot show it while the modal is still closing: it
 * disappears with the modal. Pass `onDismiss` to the Modal and open the next
 * thing through `closeThen`.
 */
export function useAfterClose(close: () => void) {
  const waiting = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onDismiss = useCallback(() => {
    clearTimeout(timer.current);
    const action = waiting.current;
    waiting.current = null;
    action?.();
  }, []);

  const closeThen = (action: () => void) => {
    if (Platform.OS === 'ios') {
      waiting.current = action;
      timer.current = setTimeout(onDismiss, CLOSE_TIMEOUT_MS);
      close();
      return;
    }
    close();
    action();
  };

  return { closeThen, onDismiss };
}
