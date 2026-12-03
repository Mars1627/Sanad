import { JwtService } from '@nestjs/jwt';
import { loadConfig } from '../../platform/config.js';
import { ProblemException } from '../../platform/http/problem.js';
import { AuthService } from './auth.service.js';
import { hashPassword } from './passwords.js';
import type { NewUser, UserRow, UsersRepository } from './users.repository.js';

class FakeUsers {
  rows: UserRow[] = [];
  async findByUsername(username: string): Promise<UserRow | null> {
    return this.rows.find((row) => row.username === username.toLowerCase()) ?? null;
  }
  async insert(user: NewUser): Promise<void> {
    this.rows.push({ ...user, user_id: `u-${this.rows.length + 1}`, active: true });
  }
}

describe('AuthService.login (US-01)', () => {
  const jwt = new JwtService({ secret: 'test-secret' });
  const users = new FakeUsers();
  const service = new AuthService(users as unknown as UsersRepository, jwt, { ...loadConfig({}), jwtTtlSeconds: 12 * 3600 });

  beforeAll(async () => {
    await users.insert({
      username: 'paramedic1',
      display_name: 'Paramedic One',
      role: 'paramedic',
      hospital_id: null,
      ambulance_id: 'amb-01',
      password_hash: await hashPassword('rapidmed-demo'),
    });
  });

  it('returns a 12-hour token whose claims carry the role and the ambulance', async () => {
    const result = await service.login('Paramedic1', 'rapidmed-demo');
    expect(result.token_type).toBe('Bearer');
    expect(result.user).toMatchObject({ username: 'paramedic1', role: 'paramedic', ambulance_id: 'amb-01' });

    const claims = jwt.verify<{ role: string; ambulance_id: string; exp: number; iat: number }>(result.access_token);
    expect(claims.role).toBe('paramedic');
    expect(claims.ambulance_id).toBe('amb-01');
    expect(claims.exp - claims.iat).toBe(12 * 3600);
    expect(new Date(result.expires_at).getTime()).toBe(claims.exp * 1000);
  });

  it('answers 401 with the same message for a wrong password and an unknown user', async () => {
    for (const [username, password] of [
      ['paramedic1', 'wrong'],
      ['nobody', 'rapidmed-demo'],
    ]) {
      const error = await service.login(username!, password!).catch((e: ProblemException) => e);
      expect(error).toBeInstanceOf(ProblemException);
      expect((error as ProblemException).getStatus()).toBe(401);
      expect((error as ProblemException).body.detail).toBe('Wrong username or password.');
    }
  });
});
