import { Controller, Get, Header, Query } from '@nestjs/common';
import { AuditQuery, type AuditRecordsResponse } from '@rapidmed/contracts';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { Roles } from '../access/index.js';
import { AuditRepository } from './audit.repository.js';

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditRepository) {}

  /** GET /api/v1/audit/records?from=&to=&flagged_only= (supervisor). US-13, QAS-5. */
  @Roles('supervisor')
  @Get('records')
  @Header('Cache-Control', 'no-store')
  async records(@Query(new ZodPipe(AuditQuery)) query: AuditQuery): Promise<AuditRecordsResponse> {
    return { records: await this.audit.list(query) };
  }
}
