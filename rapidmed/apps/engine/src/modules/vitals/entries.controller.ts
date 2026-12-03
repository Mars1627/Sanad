import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { PostEntriesRequest, type PostEntriesResponse } from '@rapidmed/contracts';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { Roles } from '../access/index.js';

@Controller('entries')
export class EntriesController {
  /**
   * POST /api/v1/entries (paramedic): the app's outbox entries, in order. ASR-2, QAS-1.
   * STUB: says it stored everything. Feature 3 stores each entry once and answers the real ack_seq.
   */
  @Roles('paramedic')
  @Post()
  @HttpCode(200)
  receive(@Body(new ZodPipe(PostEntriesRequest)) body: PostEntriesRequest): PostEntriesResponse {
    return { ack_seq: body.entries.at(-1)!.seq, applied: body.entries.length, skipped: 0 };
  }
}
