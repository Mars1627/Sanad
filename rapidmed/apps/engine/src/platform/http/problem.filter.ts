import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { ErrorCode } from '@rapidmed/contracts';
import type { Request, Response } from 'express';
import { ProblemException } from './problem.js';
import { requestIdOf } from './request-id.js';

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
};

/**
 * Turns every error into one JSON shape, RFC 9457 problem details with our
 * `code` and `request_id` (SAD Section 4.5). It never sends stack traces or
 * database messages to the client; those go to the engine's log only.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const requestId = requestIdOf(request);

    if (response.headersSent) {
      // For example an event stream that was already open.
      this.logger.warn(`Error after the answer started (${requestId}): ${String(exception)}`);
      return;
    }

    let status = 500;
    let body: Record<string, unknown> = { code: 'INTERNAL', title: 'Something went wrong on the server' };

    if (exception instanceof ProblemException) {
      status = exception.getStatus();
      body = { ...exception.body };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      body = { code: CODE_BY_STATUS[status] ?? 'INTERNAL', title: exception.message };
    }

    if (status >= 500) {
      this.logger.error(`${request.method} ${request.originalUrl} failed (${requestId})`, (exception as Error)?.stack);
    }

    if (typeof body.retry_after_s === 'number') {
      response.setHeader('Retry-After', String(Math.max(1, Math.ceil(body.retry_after_s))));
    }

    const code = String(body.code).toLowerCase().replaceAll('_', '-');
    response
      .status(status)
      .type('application/problem+json')
      .json({ type: `/problems/${code}`, status, ...body, request_id: requestId });
  }
}
