import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { loadConfig } from './platform/config.js';
import { runMigrations } from './platform/db/migrate.js';
import { configureApp } from './platform/http/configure-app.js';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  // Bring every module's schema up to date before taking requests.
  await runMigrations(config.databaseUrl, (line) => Logger.log(line, 'Migrations'));

  const app = await NestFactory.create(AppModule);
  configureApp(app);
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  Logger.log(`RapidMed engine is listening on port ${config.port}`, 'Bootstrap');
}

await bootstrap();
