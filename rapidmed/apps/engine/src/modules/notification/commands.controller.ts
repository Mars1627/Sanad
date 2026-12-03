import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import {
  type Command,
  type CommandListResponse,
  OverrideCommandRequest,
  PushRegistrationRequest,
  ShortId,
  Uuid,
} from '@rapidmed/contracts';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { Roles } from '../access/index.js';

/**
 * Destination overrides, the command inbox and push registration (US-11, ASR-6, QAS-9).
 * STUB: US-11 waits until after Milestone 3. These endpoints answer with made-up data.
 */
@Controller()
export class CommandsController {
  /** POST /api/v1/ambulances/{id}/commands (supervisor): move the ambulance to another hospital. */
  @Roles('supervisor')
  @Post('ambulances/:id/commands')
  @HttpCode(202)
  override(
    @Param('id', new ZodPipe(ShortId)) ambulanceId: string,
    @Body(new ZodPipe(OverrideCommandRequest)) body: OverrideCommandRequest,
  ): Command {
    return {
      command_id: `c-${Math.random().toString(16).slice(2, 6)}`,
      ambulance_id: ambulanceId,
      type: 'override_destination',
      target_hospital_id: body.target_hospital_id,
      status: 'sent',
      sent_at: new Date().toISOString(),
      delivered_at: null,
      acked_at: null,
    };
  }

  /** GET /api/v1/commands (supervisor): commands not yet acknowledged. */
  @Roles('supervisor')
  @Get('commands')
  list(): CommandListResponse {
    return { commands: [] };
  }

  /** GET /api/v1/inbox (paramedic): commands waiting for this ambulance. */
  @Roles('paramedic')
  @Get('inbox')
  inbox(): CommandListResponse {
    return { commands: [] };
  }

  /** POST /api/v1/commands/{id}/delivered (paramedic): the app's automatic receipt. */
  @Roles('paramedic')
  @Post('commands/:id/delivered')
  @HttpCode(204)
  delivered(@Param('id', new ZodPipe(ShortId)) _commandId: string): void {}

  /** POST /api/v1/commands/{id}/ack (paramedic): the crew tapped Acknowledge. */
  @Roles('paramedic')
  @Post('commands/:id/ack')
  @HttpCode(204)
  acknowledge(@Param('id', new ZodPipe(ShortId)) _commandId: string): void {}

  /** PUT /api/v1/devices/{id}/push-registration (paramedic): the tablet's FCM token. */
  @Roles('paramedic')
  @Put('devices/:id/push-registration')
  @HttpCode(204)
  registerPush(
    @Param('id', new ZodPipe(Uuid)) _deviceId: string,
    @Body(new ZodPipe(PushRegistrationRequest)) _body: PushRegistrationRequest,
  ): void {}
}
