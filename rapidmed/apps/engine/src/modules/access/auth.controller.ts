import { Body, Controller, Header, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { LoginRequest, type LoginResponse } from '@rapidmed/contracts';
import type { Request, Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { AuthService } from './auth.service.js';
import { Public } from './decorators.js';
import { EVENTS_COOKIE_NAME, eventsCookieOptions } from './events-cookie.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** POST /api/v1/auth/login (public). Returns a token valid for 12 hours. */
  @Public()
  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async login(
    @Body(new ZodPipe(LoginRequest)) body: LoginRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    const result = await this.auth.login(body.username, body.password);
    // The portal's live stream (GET /events) reads the token from this cookie.
    // Paramedics get no cookie: the app is woken by push messages, not by /events.
    if (result.user.role !== 'paramedic') {
      response.cookie(EVENTS_COOKIE_NAME, result.access_token, eventsCookieOptions(request, this.config.jwtTtlSeconds));
    }
    return result;
  }

  /** POST /api/v1/auth/logout (public). Removes the event-stream cookie; the app forgets its token. */
  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Req() request: Request, @Res({ passthrough: true }) response: Response): void {
    const { maxAge: _maxAge, ...options } = eventsCookieOptions(request, 0);
    response.clearCookie(EVENTS_COOKIE_NAME, options);
  }
}
