import { Body, Controller, Header, HttpCode, Post } from '@nestjs/common';
import { BreakGlassRequest, ConsentSummaryRequest, type PatientSummary } from '@rapidmed/contracts';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { type AuthUser, CurrentUser, Roles } from '../access/index.js';
import { BreakglassService } from './breakglass.service.js';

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
  breakGlass(
    @Body(new ZodPipe(BreakGlassRequest)) body: BreakGlassRequest,
    @CurrentUser() user: AuthUser,
  ): Promise<PatientSummary> {
    return this.breakglass.summary(body, user, 'break_glass');
  }
}
