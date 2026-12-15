import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { hashPassword } from './passwords.js';
import { type NewUser, UsersRepository } from './users.repository.js';

/** Every demo account uses this password. Demo data only (C4); never use it for real accounts. */
export const DEMO_PASSWORD = 'rapidmed-demo';

export const DEMO_ACCOUNTS: Omit<NewUser, 'password_hash'>[] = [
  // paramedic1 and paramedic2 share ambulance amb-01's tablet, to show that each
  // crew member's data stays apart on a shared tablet (US-01).
  { username: 'paramedic1', display_name: 'Paramedic One', role: 'paramedic', hospital_id: null, ambulance_id: 'amb-01' },
  { username: 'paramedic2', display_name: 'Paramedic Two', role: 'paramedic', hospital_id: null, ambulance_id: 'amb-01' },
  { username: 'paramedic3', display_name: 'Paramedic Three', role: 'paramedic', hospital_id: null, ambulance_id: 'amb-02' },
  { username: 'coordinator1', display_name: 'Coordinator, Hospital 1', role: 'coordinator', hospital_id: 'h-01', ambulance_id: null },
  { username: 'coordinator2', display_name: 'Coordinator, Hospital 2', role: 'coordinator', hospital_id: 'h-02', ambulance_id: null },
  // The same two roles in Cairo, near Tahrir Square (the Cairo demo point).
  { username: 'coordinator3', display_name: 'Coordinator, Hospital 26', role: 'coordinator', hospital_id: 'h-26', ambulance_id: null },
  { username: 'coordinator4', display_name: 'Coordinator, Hospital 27', role: 'coordinator', hospital_id: 'h-27', ambulance_id: null },
  { username: 'supervisor1', display_name: 'Dispatch Supervisor', role: 'supervisor', hospital_id: null, ambulance_id: null },
];

/** Creates the demo accounts at start when SEED_DEMO_ACCOUNTS is true (the default in Compose). */
@Injectable()
export class DemoAccountsSeeder implements OnApplicationBootstrap {
  private readonly logger = new Logger('DemoAccounts');

  constructor(
    private readonly users: UsersRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.seedDemoAccounts) return;
    const created: string[] = [];
    for (const account of DEMO_ACCOUNTS) {
      if (await this.users.findByUsername(account.username)) continue;
      await this.users.insert({ ...account, password_hash: await hashPassword(DEMO_PASSWORD) });
      created.push(account.username);
    }
    if (created.length) this.logger.log(`Created demo accounts: ${created.join(', ')}`);
  }
}
