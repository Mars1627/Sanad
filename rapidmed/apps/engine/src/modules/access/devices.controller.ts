import { Controller, HttpCode, Param, Post } from '@nestjs/common';
import { type DeviceRevokedResponse, Uuid } from '@rapidmed/contracts';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { Roles } from './decorators.js';

@Controller('devices')
export class DevicesController {
  /**
   * POST /api/v1/devices/{id}/revoke (supervisor). US-01, C7.
   * STUB: device revocation waits until after Milestone 3. It answers as if it worked.
   */
  @Roles('supervisor')
  @Post(':id/revoke')
  @HttpCode(202)
  revoke(@Param('id', new ZodPipe(Uuid)) deviceId: string): DeviceRevokedResponse {
    return { device_id: deviceId, keys_revoked_at: new Date().toISOString() };
  }
}
