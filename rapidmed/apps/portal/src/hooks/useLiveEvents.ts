import { EVENT_TYPES, EVENTS_PATH, type EventType } from '@rapidmed/contracts';
import { useEffect, useRef, useState } from 'react';

export type LiveState = 'connecting' | 'live' | 'reconnecting';

/** Pings come every 20 s; this long with nothing at all means the stream is dead. */
const SILENCE_MS = 50_000;
/** After the server ends the stream (for example an expired sign-in), wait this long before opening it again. */
const REOPEN_MS = 5_000;

/**
 * Keeps the portal's live stream open (GET /events, Server-Sent Events, SAD I3).
 * The browser signs it in with the HttpOnly cookie set at sign-in. If the stream
 * drops or goes quiet it is opened again, and `ready` arrives again, so the caller
 * reloads what it shows (there is no replay).
 */
export function useLiveEvents(onEvent: (type: EventType | 'ready', data: unknown) => void, onClosed: () => void): { state: LiveState; lastHeard: number | null } {
  const [state, setState] = useState<LiveState>('connecting');
  const [lastHeard, setLastHeard] = useState<number | null>(null);
  const handlers = useRef({ onEvent, onClosed });
  handlers.current = { onEvent, onClosed };

  useEffect(() => {
    let source: EventSource | null = null;
    let reopenTimer: ReturnType<typeof setTimeout> | undefined;
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const heard = () => {
      setLastHeard(Date.now());
      clearTimeout(quietTimer);
      quietTimer = setTimeout(reopen, SILENCE_MS);
    };

    function open() {
      source = new EventSource(EVENTS_PATH);
      source.addEventListener('ready', (e) => {
        setState('live');
        heard();
        handlers.current.onEvent('ready', JSON.parse((e as MessageEvent<string>).data));
      });
      source.addEventListener('ping', heard);
      for (const type of EVENT_TYPES) {
        source.addEventListener(type, (e) => {
          heard();
          handlers.current.onEvent(type, JSON.parse((e as MessageEvent<string>).data));
        });
      }
      source.onerror = () => {
        setState('reconnecting');
        // CONNECTING: the browser tries again by itself. CLOSED: the server refused, so we try later.
        if (source?.readyState === EventSource.CLOSED) {
          handlers.current.onClosed();
          clearTimeout(reopenTimer);
          reopenTimer = setTimeout(reopen, REOPEN_MS);
        }
      };
      quietTimer = setTimeout(reopen, SILENCE_MS);
    }

    function reopen() {
      if (stopped) return;
      source?.close();
      clearTimeout(quietTimer);
      setState('reconnecting');
      open();
    }

    open();
    return () => {
      stopped = true;
      source?.close();
      clearTimeout(reopenTimer);
      clearTimeout(quietTimer);
    };
  }, []);

  return { state, lastHeard };
}
