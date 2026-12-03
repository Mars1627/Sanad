import { useEffect } from 'react';

/** Locks the screen after this long with no touch (R-5: auto-lock on a shared tablet). */
export const LOCK_AFTER_MS = 5 * 60_000;

/** Calls onIdle after `ms` without a touch, a click or a key, while `active`. */
export function useIdleLock(active: boolean, onIdle: () => void, ms = LOCK_AFTER_MS): void {
  useEffect(() => {
    if (!active) return;
    let timer = setTimeout(onIdle, ms);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(onIdle, ms);
    };
    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    for (const name of events) window.addEventListener(name, reset, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const name of events) window.removeEventListener(name, reset);
    };
  }, [active, onIdle, ms]);
}
