import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, loadConfig } from './config.js';
import { Database } from './db/database.js';

/**
 * Technical building blocks every module may use: settings and the database pool.
 * It holds no business rules, and it never imports a module or an adapter.
 */
@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: () => loadConfig() }, Database],
  exports: [APP_CONFIG, Database],
})
export class PlatformModule {}
