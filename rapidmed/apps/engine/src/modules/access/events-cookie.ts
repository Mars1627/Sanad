import type { CookieOptions, Request } from 'express';

/** The cookie that carries the sign-in token to GET /events, and nowhere else. */
export const EVENTS_COOKIE_NAME = 'rapidmed_events';

export function eventsCookieOptions(request: Request, maxAgeSeconds: number): CookieOptions {
  return {
    httpOnly: true, // page scripts cannot read it
    sameSite: 'strict', // other sites cannot make the browser send it
    // Secure whenever the user reached us over HTTPS (Caddy in front); plain
    // http://localhost during development cannot keep a Secure cookie in every browser.
    secure: request.secure,
    path: '/events', // sent to the event stream only
    maxAge: maxAgeSeconds * 1000,
  };
}

/** Reads one cookie from a Cookie header without an extra package. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

export function readBearer(header: string | undefined): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  return match?.[1];
}
