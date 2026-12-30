import { useEffect, useRef } from 'react';

/** Whether the screen is still there when something slow (a picker) comes back. */
export function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
