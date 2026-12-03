import { type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { TokenClaims } from '@rapidmed/contracts';
import { ProblemException } from '../../platform/http/problem.js';
import { AuthGuard } from './auth.guard.js';
import { Public, Roles, UsesEventsCookie } from './decorators.js';
import { EVENTS_COOKIE_NAME } from './events-cookie.js';

class ExampleController {
  @Public()
  open(): void {}

  @Roles('supervisor')
  supervisorsOnly(): void {}

  @Roles('coordinator', 'supervisor')
  @UsesEventsCookie()
  events(): void {}
}

const jwt = new JwtService({ secret: 'test-secret' });
const guard = new AuthGuard(new Reflector(), jwt);

function contextFor(handler: keyof ExampleController, headers: Record<string, string> = {}) {
  const request: { headers: Record<string, string>; user?: unknown } = { headers };
  const context = {
    getHandler: () => ExampleController.prototype[handler],
    getClass: () => ExampleController,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

function token(claims: Partial<TokenClaims> = {}, expiresIn = 60): string {
  return jwt.sign(
    {
      sub: 'u-1',
      username: 'supervisor1',
      name: 'Dispatch Supervisor',
      role: 'supervisor',
      hospital_id: null,
      ambulance_id: null,
      ...claims,
    },
    { expiresIn },
  );
}

async function statusOf(promise: Promise<boolean>): Promise<number> {
  try {
    await promise;
    return 200;
  } catch (error) {
    return (error as ProblemException).getStatus();
  }
}

describe('AuthGuard', () => {
  it('lets anyone call a @Public() endpoint', async () => {
    expect(await guard.canActivate(contextFor('open').context)).toBe(true);
  });

  it('answers 401 without a token, with a bad token, and with an expired token', async () => {
    expect(await statusOf(guard.canActivate(contextFor('supervisorsOnly').context))).toBe(401);
    const bad = contextFor('supervisorsOnly', { authorization: 'Bearer not-a-token' });
    expect(await statusOf(guard.canActivate(bad.context))).toBe(401);
    const expired = contextFor('supervisorsOnly', { authorization: `Bearer ${token({}, -10)}` });
    expect(await statusOf(guard.canActivate(expired.context))).toBe(401);
  });

  it('answers 403 when the role is not allowed', async () => {
    const { context } = contextFor('supervisorsOnly', { authorization: `Bearer ${token({ role: 'paramedic', ambulance_id: 'amb-01' })}` });
    expect(await statusOf(guard.canActivate(context))).toBe(403);
  });

  it('lets the right role in and puts the user on the request', async () => {
    const { context, request } = contextFor('supervisorsOnly', { authorization: `Bearer ${token()}` });
    expect(await guard.canActivate(context)).toBe(true);
    expect(request.user).toMatchObject({ user_id: 'u-1', role: 'supervisor' });
  });

  it('reads the events cookie on the event stream only', async () => {
    const cookie = `${EVENTS_COOKIE_NAME}=${token({ role: 'coordinator', hospital_id: 'h-01' })}`;
    expect(await guard.canActivate(contextFor('events', { cookie }).context)).toBe(true);
    // The same cookie must not sign in a REST call (it is not sent there by the browser either).
    expect(await statusOf(guard.canActivate(contextFor('supervisorsOnly', { cookie }).context))).toBe(401);
  });
});
