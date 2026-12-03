import { Controller, type MessageEvent, Sse } from '@nestjs/common';
import { interval, map, merge, type Observable } from 'rxjs';
import { type AuthUser, CurrentUser, Roles, UsesEventsCookie } from '../access/index.js';
import { SseHub } from './sse-hub.js';

const PING_EVERY_MS = 20_000;

@Controller('events')
export class EventsController {
  constructor(private readonly hub: SseHub) {}

  /**
   * GET /events (coordinator, supervisor): the portal's live stream, Server-Sent Events (SAD Table 11, I3).
   * Signed in by the HttpOnly cookie set at login, because EventSource cannot send headers.
   * A `ping` every 20 s keeps proxies from closing a quiet stream.
   */
  @Roles('coordinator', 'supervisor')
  @UsesEventsCookie()
  @Sse()
  stream(@CurrentUser() user: AuthUser): Observable<MessageEvent> {
    // Empty id, as for `ready`: otherwise Nest numbers these messages itself.
    const pings = interval(PING_EVERY_MS).pipe(map((): MessageEvent => ({ type: 'ping', id: '', data: {} })));
    return merge(this.hub.subscribe(user), pings);
  }
}
