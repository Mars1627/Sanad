import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { LoginResponse, TokenClaims } from '@rapidmed/contracts';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { problems } from '../../platform/http/problem.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { UsersRepository } from './users.repository.js';

/** Sign-in for the three roles (US-01). */
@Injectable()
export class AuthService {
  /** Checked when the username does not exist, so a wrong username takes as long as a wrong password. */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly users: UsersRepository,
    private readonly jwt: JwtService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async login(username: string, password: string): Promise<LoginResponse> {
    const user = await this.users.findByUsername(username);
    this.dummyHash ??= hashPassword('not-a-real-password');
    const passwordOk = await verifyPassword(password, user?.password_hash ?? (await this.dummyHash));
    if (!user || !passwordOk || !user.active) {
      throw problems.unauthorized('Wrong username or password.');
    }

    const claims: TokenClaims = {
      sub: user.user_id,
      username: user.username,
      name: user.display_name,
      role: user.role,
      hospital_id: user.hospital_id,
      ambulance_id: user.ambulance_id,
    };
    const accessToken = await this.jwt.signAsync(claims, { expiresIn: this.config.jwtTtlSeconds });
    const { exp } = this.jwt.decode<{ exp: number }>(accessToken);

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_at: new Date(exp * 1000).toISOString(),
      user: {
        user_id: user.user_id,
        username: user.username,
        display_name: user.display_name,
        role: user.role,
        hospital_id: user.hospital_id,
        ambulance_id: user.ambulance_id,
      },
    };
  }
}
