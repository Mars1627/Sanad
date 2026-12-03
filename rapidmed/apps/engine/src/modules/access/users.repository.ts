import { Injectable } from '@nestjs/common';
import type { Role } from '@rapidmed/contracts';
import { Database } from '../../platform/db/database.js';

export interface UserRow {
  user_id: string;
  username: string;
  display_name: string;
  role: Role;
  hospital_id: string | null;
  ambulance_id: string | null;
  password_hash: string;
  active: boolean;
}

export type NewUser = Omit<UserRow, 'user_id' | 'active'>;

/** Reads and writes the access schema only. */
@Injectable()
export class UsersRepository {
  constructor(private readonly db: Database) {}

  async findByUsername(username: string): Promise<UserRow | null> {
    const { rows } = await this.db.query<UserRow>(
      `SELECT user_id, username, display_name, role, hospital_id, ambulance_id, password_hash, active
         FROM access.user_account
        WHERE username = $1`,
      [username.toLowerCase()],
    );
    return rows[0] ?? null;
  }

  async insert(user: NewUser): Promise<void> {
    await this.db.query(
      `INSERT INTO access.user_account (username, display_name, role, hospital_id, ambulance_id, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (username) DO NOTHING`,
      [user.username.toLowerCase(), user.display_name, user.role, user.hospital_id, user.ambulance_id, user.password_hash],
    );
  }
}
