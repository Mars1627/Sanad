import type { EventType } from '@rapidmed/contracts';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { type LiveState, useLiveEvents } from './useLiveEvents.js';

interface Listener {
  onEvent(type: EventType | 'ready', data: unknown): void;
  onClosed?(): void;
}

interface LiveHub {
  state: LiveState;
  subscribe(listener: Listener): () => void;
}

const LiveContext = createContext<LiveHub | null>(null);

/**
 * One live stream (GET /events) for the whole page, shared by every panel, so the
 * incoming list and the beds do not each open their own connection.
 */
export function LiveEventsProvider({ children }: { children: ReactNode }) {
  const listeners = useRef(new Set<Listener>());
  const live = useLiveEvents(
    (type, data) => {
      for (const listener of listeners.current) listener.onEvent(type, data);
    },
    () => {
      for (const listener of listeners.current) listener.onClosed?.();
    },
  );
  const subscribe = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);
  const hub = useMemo(() => ({ state: live.state, subscribe }), [live.state, subscribe]);
  return <LiveContext.Provider value={hub}>{children}</LiveContext.Provider>;
}

/**
 * Hears every live event while the component is on screen; `onClosed` runs when the
 * server ended the stream (for example an expired sign-in). Returns the stream's state.
 */
export function useLive(onEvent: Listener['onEvent'], onClosed?: () => void): LiveState {
  const hub = useContext(LiveContext);
  if (!hub) throw new Error('useLive needs a LiveEventsProvider around it');
  const handlers = useRef({ onEvent, onClosed });
  handlers.current = { onEvent, onClosed };
  const { subscribe } = hub;
  useEffect(
    () =>
      subscribe({
        onEvent: (type, data) => handlers.current.onEvent(type, data),
        onClosed: () => handlers.current.onClosed?.(),
      }),
    [subscribe],
  );
  return hub.state;
}
