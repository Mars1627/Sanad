import {
  API_PREFIX,
  type BreakGlassRequest,
  type ConsentSummaryRequest,
  type CreateReservationRequest,
  type DestinationsRequest,
  DestinationsResponse,
  LoginResponse,
  NoBedProblem,
  PatientSummary,
  type PostEntriesRequest,
  PostEntriesResponse,
  ProblemDetails,
  Reservation,
} from '@rapidmed/contracts';
import type { z } from 'zod';

/** The engine answered with an error (RFC 9457 problem details). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: ProblemDetails | null,
  ) {
    super(problem?.detail ?? problem?.title ?? `Request failed (${status})`);
  }
}

/** No answer at all: the tablet has no signal, or the engine is down. */
export class NetworkError extends Error {
  constructor() {
    super('No connection to RapidMed.');
  }
}

export interface ApiOptions<S extends z.ZodType> {
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  token?: string;
  headers?: Record<string, string>;
  /** The shape the answer must have, from @rapidmed/contracts. */
  schema: S;
  /** Give up after this long: a weak signal can hold a request open for minutes. */
  timeoutMs?: number;
}

/** Calls the engine under /api/v1 and checks the answer against its contract. */
export async function api<S extends z.ZodType>(path: string, options: ApiOptions<S>): Promise<z.infer<S>> {
  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method: options.method ?? 'GET',
      cache: 'no-store',
      headers: {
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
    });
  } catch {
    throw new NetworkError();
  }
  if (!response.ok) {
    const problem = ProblemDetails.safeParse(await response.json().catch(() => null));
    throw new ApiError(response.status, problem.success ? problem.data : null);
  }
  return options.schema.parse(await response.json());
}

export function signInOnline(username: string, password: string): Promise<LoginResponse> {
  return api('/auth/login', { method: 'POST', body: { username, password }, schema: LoginResponse, timeoutMs: 8_000 });
}

/** POST /entries: one batch of the outbox, in order. Answers ack_seq. */
export function postEntries(body: PostEntriesRequest, token: string): Promise<PostEntriesResponse> {
  return api('/entries', { method: 'POST', body, token, schema: PostEntriesResponse });
}

/** POST /destinations: the top 3 hospitals (Ranking, Feature 1). */
export function findDestinations(body: DestinationsRequest, token: string): Promise<DestinationsResponse> {
  return api('/destinations', { method: 'POST', body, token, schema: DestinationsResponse });
}

/** POST /reservations: hold a bed. The same key on a retry never holds two beds (ADR-002). */
export function reserveBed(body: CreateReservationRequest, token: string, idempotencyKey: string): Promise<Reservation> {
  return api('/reservations', { method: 'POST', body, token, headers: { 'idempotency-key': idempotencyKey }, schema: Reservation });
}

/** POST /reservations/{id}/release: give the bed back (the crew went elsewhere). */
export function releaseBed(reservationId: string, token: string): Promise<Reservation> {
  return api(`/reservations/${encodeURIComponent(reservationId)}/release`, { method: 'POST', token, schema: Reservation });
}

/** POST /summaries/consent: fetch a patient summary with patient consent (Feature 2, US-04). */
export function consentSummary(body: ConsentSummaryRequest, token: string): Promise<PatientSummary> {
  return api('/summaries/consent', { method: 'POST', body, token, schema: PatientSummary, timeoutMs: 65_000 });
}

/** POST /summaries/break-glass: fetch a patient summary without consent; reason required (Feature 2, US-04). */
export function breakGlassSummary(body: BreakGlassRequest, token: string): Promise<PatientSummary> {
  return api('/summaries/break-glass', { method: 'POST', body, token, schema: PatientSummary, timeoutMs: 65_000 });
}

/** The 409 answer when the last bed was taken: it names the next-best hospital, if there is one. */
export function noBedProblem(error: unknown): NoBedProblem | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const parsed = NoBedProblem.safeParse(error.problem);
  return parsed.success ? parsed.data : null;
}
