import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { BedType, LatLon } from '@rapidmed/contracts';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { ReservationRepository } from './reservation.repository.js';

/**
 * 25 made-up hospitals around Alexandria (C4: synthetic data, no real names), so
 * ranking has more than 8 to choose from (QAS-3: 25 hospitals). Hospital 1 and 2
 * have coordinator accounts; both are in the top three from the app's demo
 * position downtown.
 */
export const DEMO_HOSPITALS: Array<{
  hospital_id: string;
  name: string;
  location: LatLon;
  available: Record<BedType, number>;
}> = [
  hospital(1, 31.2135, 29.9443, 2, 4, 12),
  hospital(2, 31.1975, 29.9097, 1, 2, 8),
  hospital(3, 31.2401, 29.9652, 3, 6, 20),
  hospital(4, 31.233, 29.95, 0, 2, 6),
  hospital(5, 31.253, 29.992, 2, 4, 14),
  hospital(6, 31.262, 30.005, 1, 2, 9),
  hospital(7, 31.274, 30.023, 0, 1, 7),
  hospital(8, 31.28, 30.033, 2, 3, 12),
  hospital(9, 31.31, 30.065, 1, 2, 8),
  hospital(10, 31.205, 29.955, 3, 8, 24),
  hospital(11, 31.188, 29.902, 1, 2, 10),
  hospital(12, 31.203, 29.882, 1, 2, 6),
  hospital(13, 31.178, 29.883, 0, 2, 8),
  hospital(14, 31.133, 29.815, 1, 2, 9),
  hospital(15, 31.103, 29.772, 1, 1, 6),
  hospital(16, 31.05, 29.8, 0, 1, 8),
  hospital(17, 31.249, 29.98, 2, 5, 16),
  hospital(18, 31.27, 30.0, 1, 2, 8),
  hospital(19, 31.197, 30.01, 0, 2, 10),
  hospital(20, 31.226, 29.962, 1, 3, 10),
  hospital(21, 31.23, 30.005, 2, 2, 9),
  hospital(22, 31.185, 29.96, 1, 2, 8),
  hospital(23, 31.29, 30.048, 1, 2, 7),
  hospital(24, 31.115, 29.795, 1, 2, 8),
  hospital(25, 31.256, 30.025, 1, 3, 11),
];

function hospital(n: number, lat: number, lon: number, resuscitation: number, icu: number, general: number) {
  return {
    hospital_id: `h-${String(n).padStart(2, '0')}`,
    name: `Hospital ${n}`,
    location: { lat, lon },
    available: { resuscitation, icu, general },
  };
}

/** Adds the demo hospitals at start when SEED_DEMO_ACCOUNTS is true (the default in Compose). */
@Injectable()
export class DemoHospitalsSeeder implements OnApplicationBootstrap {
  private readonly logger = new Logger('DemoHospitals');

  constructor(
    private readonly repository: ReservationRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.seedDemoAccounts) return;
    let added = 0;
    for (const demo of DEMO_HOSPITALS) {
      const row = { hospital_id: demo.hospital_id, name: demo.name, lat: demo.location.lat, lon: demo.location.lon };
      if (await this.repository.addHospital(row, demo.available)) added += 1;
    }
    if (added > 0) this.logger.log(`Added ${added} demo hospitals`);
  }
}
