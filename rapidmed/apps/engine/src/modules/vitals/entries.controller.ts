import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { PostEntriesRequest, type PostEntriesResponse } from '@rapidmed/contracts';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { type AuthUser, CurrentUser, Roles } from '../access/index.js';
import { IngestService } from './ingest.service.js';

@Controller('entries')
export class EntriesController {
  constructor(private readonly ingest: IngestService) {}

  /**
   * POST /api/v1/entries (paramedic): the app's outbox entries, in order (ASR-2, QAS-1).
   * Answers ack_seq: the app may count every entry up to it as safely stored.
   * Sending the same batch twice is safe: stored entries are skipped.
   */
  @Roles('paramedic')
  @Post()
  @HttpCode(200)
  receive(@Body(new ZodPipe(PostEntriesRequest)) body: PostEntriesRequest, @CurrentUser() user: AuthUser): Promise<PostEntriesResponse> {
    return this.ingest.receive(user, body);
  }
}
