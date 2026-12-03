import { z } from 'zod';
import { IsoDateTime, Role, ShortId } from './common.js';

/** POST /api/v1/auth/login (public). US-01. */
export const LoginRequest = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

/** Who is signed in. A coordinator belongs to one hospital, a paramedic to one ambulance. */
export const SessionUser = z.object({
  user_id: z.string(),
  username: z.string(),
  display_name: z.string(),
  role: Role,
  hospital_id: ShortId.nullable(),
  ambulance_id: ShortId.nullable(),
});
export type SessionUser = z.infer<typeof SessionUser>;

export const LoginResponse = z.object({
  access_token: z.string(),
  token_type: z.literal('Bearer'),
  /** The token is valid for 12 hours and is not refreshed (SAD Section 4.1). */
  expires_at: IsoDateTime,
  user: SessionUser,
});
export type LoginResponse = z.infer<typeof LoginResponse>;

/** The claims inside the signed token. */
export const TokenClaims = z.object({
  sub: z.string(),
  username: z.string(),
  name: z.string(),
  role: Role,
  hospital_id: ShortId.nullable(),
  ambulance_id: ShortId.nullable(),
});
export type TokenClaims = z.infer<typeof TokenClaims>;
