import { Body, Controller, Header, HttpCode, Post } from '@nestjs/common';
import { BreakGlassRequest, ConsentSummaryRequest, type PatientSummary } from '@rapidmed/contracts';
import { ProblemException } from '../../platform/http/problem.js';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { type AuthUser, CurrentUser, Roles } from '../access/index.js';
import { BreakglassService } from './breakglass.service.js';

const breakGlassPipe = new ZodPipe(BreakGlassRequest);

/** Patient summaries (US-04). The patient ID is in the body, never in the URL. */
@Controller('summaries')
export class SummariesController {
  constructor(private readonly breakglass: BreakglassService) {}

  /** POST /api/v1/summaries/consent (paramedic): the patient agreed. */
  @Roles('paramedic')
  @Post('consent')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  consent(
    @Body(new ZodPipe(ConsentSummaryRequest)) body: ConsentSummaryRequest,
    @CurrentUser() user: AuthUser,
  ): Promise<PatientSummary> {
    return this.breakglass.summary(body, user, 'consent');
  }

  /** POST /api/v1/summaries/break-glass (paramedic): the patient cannot consent; a reason is required. */
  @Roles('paramedic')
  @Post('break-glass')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  breakGlass(@Body() rawBody: unknown, @CurrentUser() user: AuthUser): Promise<PatientSummary> {
    // Check reason before Zod so a missing/blank reason always returns 400 REASON_MISSING (QAS-5).
    const reason = (rawBody as { reason?: unknown } | null)?.reason;
    if (typeof reason !== 'string' || reason.trim().length === 0) {
      throw new ProblemException(400, {
        code: 'REASON_MISSING',
        title: 'A reason is required for break-glass access',
        detail: 'Explain why the patient cannot give consent before opening their summary.',
      });
    }
    const body = breakGlassPipe.transform(rawBody);
    return this.breakglass.summary(body, user, 'break_glass');
  }
}
