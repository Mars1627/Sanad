import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { loadConfig } from './platform/config.js';
import { runMigrations } from './platform/db/migrate.js';
import { configureApp } from './platform/http/configure-app.js';
import { applyTlsPolicy } from './platform/tls-policy.js';

async function bootstrap(): Promise<void> {
  // Every TLS connection the engine opens: TLS 1.3 with hybrid ML-KEM key exchange (SAD Section 4.1).
  if (!applyTlsPolicy()) {
    const problem = `This Node.js (${process.version}) cannot offer the hybrid ML-KEM key exchange; it needs OpenSSL 3.5, as in Node.js 24.`;
    if (process.env.NODE_ENV === 'production') throw new Error(problem);
    Logger.warn(`${problem} Outgoing TLS uses the defaults on this computer.`, 'Bootstrap');
  }
  const config = loadConfig();
  // Bring every module's schema up to date before taking requests.
  await runMigrations(config.databaseUrl, (line) => Logger.log(line, 'Migrations'));

  const app = await NestFactory.create(AppModule);
  configureApp(app);
  app.enableShutdownHooks();
  await app.listen(config.port, config.host);
  Logger.log(`RapidMed engine is listening on port ${config.port}`, 'Bootstrap');
}

await bootstrap();
