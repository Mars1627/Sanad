import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { BedType, LatLon } from '@rapidmed/contracts';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { ReservationRepository } from './reservation.repository.js';

/**
 * 50 made-up hospitals (C4: synthetic data, no real names): 25 around Alexandria
 * (Hospital 1 to 25) and 25 around Cairo (Hospital 26 to 50). The maps provider only
 * gives driving times; which hospitals there are comes from this list, so a crew in
 * either city is offered the hospitals near it, and ranking always has more than 8 to
 * choose from (QAS-3). Hospital 1 and 2 have coordinator accounts and are in the top
 * three from the demo point downtown Alexandria; Hospital 26 and 27 have them in Cairo,
 * near Tahrir Square, the Cairo demo point.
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
  // Cairo: Garden City, downtown, Zamalek, Dokki, Mohandessin, Giza, Haram, Maadi, Manial,
  // Sayeda Zeinab, Abbassia, Shubra, Heliopolis, Nasr City, Ain Shams, Mokattam, New Cairo,
  // Sheraton, El Marg, Helwan, 6th of October, Sheikh Zayed, Imbaba, Obour, Rehab.
  hospital(26, 30.0313, 31.2306, 2, 5, 20),
  hospital(27, 30.0436, 31.2445, 2, 4, 16),
  hospital(28, 30.0626, 31.2197, 1, 2, 8),
  hospital(29, 30.0385, 31.2118, 1, 3, 10),
  hospital(30, 30.0566, 31.2005, 0, 2, 9),
  hospital(31, 30.0131, 31.2089, 1, 2, 12),
  hospital(32, 29.9937, 31.1653, 1, 2, 8),
  hospital(33, 29.9602, 31.2569, 2, 4, 14),
  hospital(34, 30.0204, 31.2289, 1, 2, 9),
  hospital(35, 30.0297, 31.2444, 0, 1, 6),
  hospital(36, 30.0718, 31.2835, 3, 6, 22),
  hospital(37, 30.087, 31.244, 1, 2, 10),
  hospital(38, 30.0912, 31.3226, 2, 4, 15),
  hospital(39, 30.059, 31.34, 2, 3, 12),
  hospital(40, 30.131, 31.329, 1, 2, 9),
  hospital(41, 30.017, 31.301, 0, 2, 7),
  hospital(42, 30.0185, 31.43, 2, 5, 18),
  hospital(43, 30.104, 31.37, 1, 3, 10),
  hospital(44, 30.152, 31.337, 1, 1, 6),
  hospital(45, 29.849, 31.334, 1, 2, 11),
  hospital(46, 29.97, 30.95, 2, 3, 12),
  hospital(47, 30.043, 30.982, 1, 3, 10),
  hospital(48, 30.076, 31.21, 1, 2, 8),
  hospital(49, 30.227, 31.473, 0, 2, 7),
  hospital(50, 30.061, 31.492, 1, 2, 9),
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
