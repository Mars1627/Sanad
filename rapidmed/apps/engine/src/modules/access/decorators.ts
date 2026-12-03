import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@rapidmed/contracts';

export const IS_PUBLIC = 'rapidmed:is-public';
export const REQUIRED_ROLES = 'rapidmed:roles';
export const USES_EVENTS_COOKIE = 'rapidmed:events-cookie';

/** Anyone may call this endpoint, signed in or not (login and health only). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Only these roles may call this endpoint (SAD Table 10, "Caller (Role)"). */
export const Roles = (...roles: Role[]) => SetMetadata(REQUIRED_ROLES, roles);

/**
 * The browser's EventSource cannot send an Authorization header, so the
 * /events stream also accepts the sign-in token from an HttpOnly cookie
 * (SAD Section 4.1). Every other endpoint accepts the Bearer header only.
 */
export const UsesEventsCookie = () => SetMetadata(USES_EVENTS_COOKIE, true);

/** The signed-in user, as the guard read it from the token. */
export interface AuthUser {
  user_id: string;
  username: string;
  display_name: string;
  role: Role;
  hospital_id: string | null;
  ambulance_id: string | null;
}

/** Puts the signed-in user into a controller method: `@CurrentUser() user: AuthUser`. */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): AuthUser => {
  return context.switchToHttp().getRequest<{ user: AuthUser }>().user;
});

/**
 * A coordinator may only see their own hospital; a supervisor may see every hospital.
 * Use it in any endpoint that has a hospital ID in its path.
 */
export function canSeeHospital(user: AuthUser, hospitalId: string): boolean {
  return user.role === 'supervisor' || (user.role === 'coordinator' && user.hospital_id === hospitalId);
}
