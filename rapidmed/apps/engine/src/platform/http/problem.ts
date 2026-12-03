import { HttpException } from '@nestjs/common';
import type { ErrorCode, FieldError } from '@rapidmed/contracts';

/** What goes into an error answer, besides the status (SAD Section 4.5, Table 13). */
export interface ProblemBody {
  code: ErrorCode;
  /** A short summary for people. */
  title: string;
  /** A plain explanation of this case. */
  detail?: string;
  /** Extra fields, for example next_best_hospital on 409 NO_BED. */
  [extra: string]: unknown;
}

/**
 * Throw this from any module to answer with one RFC 9457 problem:
 *   throw new ProblemException(409, { code: 'NO_BED', title: 'No bed left', next_best_hospital })
 */
export class ProblemException extends HttpException {
  constructor(status: number, body: ProblemBody) {
    super(body, status);
  }

  get body(): ProblemBody {
    return this.getResponse() as ProblemBody;
  }
}

export const problems = {
  validation(errors: FieldError[]): ProblemException {
    return new ProblemException(400, {
      code: 'VALIDATION_FAILED',
      title: 'The request is not valid',
      detail: errors.map((e) => (e.path ? `${e.path}: ${e.message}` : e.message)).join('; '),
      errors,
    });
  },
  unauthorized(detail = 'Sign in first'): ProblemException {
    return new ProblemException(401, { code: 'UNAUTHORIZED', title: 'Not signed in', detail });
  },
  forbidden(detail = 'Your role may not do this'): ProblemException {
    return new ProblemException(403, { code: 'FORBIDDEN', title: 'Not allowed', detail });
  },
  notFound(detail: string): ProblemException {
    return new ProblemException(404, { code: 'NOT_FOUND', title: 'Not found', detail });
  },
};
