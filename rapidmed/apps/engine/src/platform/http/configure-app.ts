import type { INestApplication } from '@nestjs/common';
import type { Express } from 'express';
import { ProblemDetailsFilter } from './problem.filter.js';
import { requestIdMiddleware } from './request-id.js';

/**
 * HTTP settings shared by main.ts and the integration tests, so the tests
 * run the engine exactly as it runs in Docker.
 */
export function configureApp(app: INestApplication): void {
  // REST under /api/v1; the live event stream stays at /events (SAD Section 4.1).
  app.setGlobalPrefix('api/v1', { exclude: ['events'] });
  app.use(requestIdMiddleware);
  app.useGlobalFilters(new ProblemDetailsFilter());

  const express = app.getHttpAdapter().getInstance() as Express;
  express.disable('x-powered-by');
  // Caddy runs in front of the engine; trust its X-Forwarded-Proto so we know when the user is on HTTPS.
  express.set('trust proxy', 'loopback, uniquelocal');
}
