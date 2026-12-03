import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { DemoAccountsSeeder } from './demo-accounts.js';
import { DevicesController } from './devices.controller.js';
import { HealthController } from './health.controller.js';
import { UsersRepository } from './users.repository.js';

/**
 * API and access control (SAD Table 7). Owner: Omar.
 * Signs users in, checks the token and role before every endpoint (AuthGuard
 * runs for the whole engine), and answers the health check.
 */
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        secret: config.jwtSecret,
        signOptions: { algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController, HealthController, DevicesController],
  providers: [UsersRepository, AuthService, DemoAccountsSeeder, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AccessModule {}
