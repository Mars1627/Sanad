import type { BedType, LatLon } from '@rapidmed/contracts';

/** Made-up hospitals in Alexandria for the stub (C4: synthetic data). Ziad owns hospital and bed data. */
export const DEMO_HOSPITALS: Array<{
  hospital_id: string;
  name: string;
  location: LatLon;
  available: Record<BedType, number>;
}> = [
  { hospital_id: 'h-01', name: 'Hospital 1', location: { lat: 31.2135, lon: 29.9443 }, available: { resuscitation: 2, icu: 4, general: 12 } },
  { hospital_id: 'h-02', name: 'Hospital 2', location: { lat: 31.1975, lon: 29.9097 }, available: { resuscitation: 1, icu: 2, general: 8 } },
  { hospital_id: 'h-03', name: 'Hospital 3', location: { lat: 31.2401, lon: 29.9652 }, available: { resuscitation: 3, icu: 6, general: 20 } },
];
