import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { type Role, TokenClaims } from '@rapidmed/contracts';
import type { Request } from 'express';
import { problems } from '../../platform/http/problem.js';
import { type AuthUser, IS_PUBLIC, REQUIRED_ROLES, USES_EVENTS_COOKIE } from './decorators.js';
import { EVENTS_COOKIE_NAME, readBearer, readCookie } from './events-cookie.js';

/**
 * Runs before every endpoint (the "authenticate actors" and "authorise actors"
 * tactics, SAD Table 5). It checks the sign-in token, then the role.
 * Answers 401 UNAUTHORIZED without a valid token, 403 FORBIDDEN for a wrong role.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const cookieAllowed = this.reflector.getAllAndOverride<boolean>(USES_EVENTS_COOKIE, targets);
    const token =
      readBearer(request.headers.authorization) ??
      (cookieAllowed ? readCookie(request.headers.cookie, EVENTS_COOKIE_NAME) : undefined);
    if (!token) throw problems.unauthorized();

    let claims: TokenClaims;
    try {
      claims = TokenClaims.parse(await this.jwt.verifyAsync(token));
    } catch {
      throw problems.unauthorized('Your sign-in has expired or is not valid. Sign in again.');
    }

    request.user = {
      user_id: claims.sub,
      username: claims.username,
      display_name: claims.name,
      role: claims.role,
      hospital_id: claims.hospital_id,
      ambulance_id: claims.ambulance_id,
    };

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(REQUIRED_ROLES, targets);
    if (roles && !roles.includes(claims.role)) {
      throw problems.forbidden(`Only a ${roles.join(' or ')} may do this.`);
    }
    return true;
  }
}
