import { Injectable, type MessageEvent } from '@nestjs/common';
import type { LiveEvent } from '@rapidmed/contracts';
import { Observable } from 'rxjs';
import type { AuthUser } from '../access/index.js';

interface Subscriber {
  user: AuthUser;
  send: (event: MessageEvent) => void;
}

/**
 * The SSE hub: keeps every open portal stream and sends each live event to
 * the streams that should see it. Events carry IDs only (zero-PHI rule, C8).
 */
@Injectable()
export class SseHub {
  private readonly subscribers = new Set<Subscriber>();

  /** One portal stream. The first event, `ready`, tells the portal to load its view again (no replay). */
  subscribe(user: AuthUser): Observable<MessageEvent> {
    return new Observable<MessageEvent>((observer) => {
      const subscriber: Subscriber = { user, send: (event) => observer.next(event) };
      this.subscribers.add(subscriber);
      // An empty id: only real events carry an id, and there is nothing to resume from.
      observer.next({ type: 'ready', id: '', data: { at: new Date().toISOString() } });
      return () => this.subscribers.delete(subscriber);
    });
  }

  /** Sends one event to every stream allowed to see it. Returns how many got it. */
  publish(event: LiveEvent): number {
    let delivered = 0;
    for (const subscriber of this.subscribers) {
      if (!shouldReceive(subscriber.user, event)) continue;
      subscriber.send({ id: event.event_id, type: event.type, data: event.data });
      delivered++;
    }
    return delivered;
  }

  get openStreams(): number {
    return this.subscribers.size;
  }
}

/** Who sees which event: a coordinator sees their own hospital; a supervisor sees everything. */
export function shouldReceive(user: AuthUser, event: LiveEvent): boolean {
  if (user.role === 'supervisor') return true;
  if (user.role !== 'coordinator') return false;
  switch (event.type) {
    case 'reservation.changed':
    case 'capacity.changed':
      return event.data.hospital_id === user.hospital_id;
    case 'incident.changed':
      // Only an ID; the portal reloads only if this case is on its incoming list.
      return true;
    case 'command.changed':
    case 'ambulance.changed':
      return false; // dispatch screen only
  }
}
