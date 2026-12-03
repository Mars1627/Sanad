import { Module } from '@nestjs/common';
import { FcmAdapter } from './fcm.adapter.js';
import { PUSH_PORT } from './push.port.js';

/** FCM adapter behind PushPort (SAD Table 12). */
@Module({
  providers: [{ provide: PUSH_PORT, useClass: FcmAdapter }],
  exports: [PUSH_PORT],
})
export class FcmModule {}
