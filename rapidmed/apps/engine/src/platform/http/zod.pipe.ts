import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { problems } from './problem.js';

/**
 * Checks a body, query or route parameter against a shape from @rapidmed/contracts.
 * A bad request gets 400 VALIDATION_FAILED with one line per wrong field.
 *
 *   @Post() create(@Body(new ZodPipe(CreateReservationRequest)) body: CreateReservationRequest)
 */
export class ZodPipe<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw problems.validation(
      result.error.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message })),
    );
  }
}
