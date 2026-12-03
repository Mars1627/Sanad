import { API_PREFIX, LoginResponse, ProblemDetails } from '@rapidmed/contracts';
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
