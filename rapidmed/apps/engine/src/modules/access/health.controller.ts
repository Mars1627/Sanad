import { Controller, Get, Res } from '@nestjs/common';
import type { HealthResponse } from '@rapidmed/contracts';
import type { Response } from 'express';
import { Database } from '../../platform/db/database.js';
import { Public } from './decorators.js';

const VERSION = process.env.npm_package_version ?? '0.1.0';

/** GET /api/v1/health (public). The monitor polls it every 30 s (SAD Section 3.4, I7). */
@Controller('health')
export class HealthController {
  constructor(private readonly db: Database) {}

  @Public()
  @Get()
  async health(@Res({ passthrough: true }) response: Response): Promise<HealthResponse> {
    const databaseUp = await this.db.isUp();
    if (!databaseUp) response.status(503);
    return {
      status: databaseUp ? 'ok' : 'degraded',
      database: databaseUp ? 'up' : 'down',
      time: new Date().toISOString(),
      version: VERSION,
    };
  }
}
