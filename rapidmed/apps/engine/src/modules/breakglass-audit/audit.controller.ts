import { Controller, Get, Header, Query } from '@nestjs/common';
import { AuditQuery, type AuditRecordsResponse } from '@rapidmed/contracts';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { Roles } from '../access/index.js';

@Controller('audit')
export class AuditController {
  /**
   * GET /api/v1/audit/records?from=&to=&flagged_only= (supervisor). US-13, QAS-5.
   * STUB: answers an empty list until Feature 2 writes audit records.
   */
  @Roles('supervisor')
  @Get('records')
  @Header('Cache-Control', 'no-store')
  records(@Query(new ZodPipe(AuditQuery)) _query: AuditQuery): AuditRecordsResponse {
    return { records: [] };
  }
}
