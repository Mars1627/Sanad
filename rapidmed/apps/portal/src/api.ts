import {
  API_PREFIX,
  AuditRecordsResponse,
  HospitalCapacity,
  HospitalListResponse,
  IncomingResponse,
  LoginResponse,
  ProblemDetails,
  type UpdateCapacityRequest,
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

/** No answer at all: the network is down, or the engine is. */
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
      signal: AbortSignal.timeout(15_000),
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

export function signIn(username: string, password: string): Promise<LoginResponse> {
  return api('/auth/login', { method: 'POST', body: { username, password }, schema: LoginResponse });
}

/** Removes the live-stream cookie on the server; the portal then forgets the token. */
export async function signOut(): Promise<void> {
  await fetch(`${API_PREFIX}/auth/logout`, { method: 'POST' }).catch(() => undefined);
}

/** GET /hospitals/{id}/incoming: who is coming, with triage and the latest vital signs (US-07). */
export function getIncoming(hospitalId: string, token: string): Promise<IncomingResponse> {
  return api(`/hospitals/${encodeURIComponent(hospitalId)}/incoming`, { token, schema: IncomingResponse });
}

/** GET /hospitals (supervisor): every hospital, for choosing which incoming list to watch. */
export function getHospitals(token: string): Promise<HospitalListResponse> {
  return api('/hospitals', { token, schema: HospitalListResponse });
}

/** GET /hospitals/{id}/capacity: available, held and free beds by type (US-06). */
export function getCapacity(hospitalId: string, token: string): Promise<HospitalCapacity> {
  return api(`/hospitals/${encodeURIComponent(hospitalId)}/capacity`, { token, schema: HospitalCapacity });
}

/** PUT /hospitals/{id}/capacity (the hospital's coordinator): set available beds of one type. */
export function updateCapacity(hospitalId: string, body: UpdateCapacityRequest, token: string): Promise<HospitalCapacity> {
  return api(`/hospitals/${encodeURIComponent(hospitalId)}/capacity`, { method: 'PUT', body, token, schema: HospitalCapacity });
}

/** GET /audit/records (supervisor): tamper-evident break-glass and consent access log (US-13, Feature 2). */
export function listAuditRecords(
  params: { from: string; to: string; flagged_only?: boolean },
  token: string,
): Promise<AuditRecordsResponse> {
  const qs = new URLSearchParams({ from: params.from, to: params.to });
  if (params.flagged_only) qs.set('flagged_only', 'true');
  return api(`/audit/records?${qs.toString()}`, { token, schema: AuditRecordsResponse });
}
