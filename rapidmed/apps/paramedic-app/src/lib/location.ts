import type { LatLon } from '@rapidmed/contracts';

/**
 * Where the crew is, for ranking hospitals (US-03). The app ranks from the device's own
 * position whenever the browser gives one, and never puts another place in its stead
 * without saying so: when there is no position, the crew is told why and chooses.
 */

/** Offered only when the device cannot tell where it is: the middle of each demo city. */
export const DEMO_POINTS = [
  { id: 'cairo', name: 'Tahrir Square, Cairo', location: { lat: 30.0444, lon: 31.2357 } },
  { id: 'alexandria', name: 'downtown Alexandria', location: { lat: 31.2001, lon: 29.9187 } },
] as const satisfies ReadonlyArray<{ id: string; name: string; location: LatLon }>;

export type DemoPoint = (typeof DEMO_POINTS)[number];

/** How long to wait for a position: a laptop that finds itself by Wi-Fi can take several seconds. */
export const POSITION_TIMEOUT_MS = 15_000;

export type Whereabouts = { found: true; location: LatLon; accuracy_m: number | null } | { found: false; reason: string };

/** The part of the browser's Geolocation API used here, so tests can stand in for it. */
export interface GeolocationLike {
  getCurrentPosition(
    success: (position: { coords: { latitude: number; longitude: number; accuracy?: number | null } }) => void,
    failure: (error: { code: number }) => void,
    options: PositionOptions,
  ): void;
}

/** Asks the browser where this device is. Always settles: with a position, or with the reason there is none. */
export function whereAmI(
  geolocation: GeolocationLike | undefined = globalThis.navigator?.geolocation,
  secure: boolean = globalThis.isSecureContext ?? true,
): Promise<Whereabouts> {
  // Browsers give a position only to https:// pages and http://localhost, and refuse the rest at once.
  if (!secure) return Promise.resolve({ found: false, reason: NOT_SECURE });
  if (!geolocation) return Promise.resolve({ found: false, reason: 'this browser cannot share its location' });
  return new Promise((resolve) => {
    geolocation.getCurrentPosition(
      (position) =>
        resolve({
          found: true,
          location: { lat: position.coords.latitude, lon: position.coords.longitude },
          accuracy_m: position.coords.accuracy ?? null,
        }),
      (error) => resolve({ found: false, reason: whyNoPosition(error.code) }),
      { timeout: POSITION_TIMEOUT_MS, maximumAge: 60_000 },
    );
  });
}

const NOT_SECURE =
  'browsers share the location only with pages opened over https:// or at http://localhost, and this page is neither ' +
  '(open it at http://localhost:8080 on the computer running RapidMed, or over https://)';

/** The reason, in words, for a GeolocationPositionError code (1 denied, 2 unavailable, 3 time-out). */
export function whyNoPosition(code: number): string {
  switch (code) {
    case 1:
      return 'location is blocked for this page or for the browser (allow it with the icon at the left of the address bar, and check that Location is on in the computer or phone settings)';
    case 2:
      return 'the device could not work out where it is (turn on Location in the computer or phone settings; a PC without Wi-Fi often cannot tell)';
    case 3:
      return `no position came within ${POSITION_TIMEOUT_MS / 1000} seconds`;
    default:
      return 'the browser did not give a position';
  }
}

/** "within about 30 m", "within about 2.5 km": how sure the browser is of the position. */
export function accuracyText(metres: number | null): string {
  if (metres === null || !Number.isFinite(metres)) return 'accuracy unknown';
  if (metres < 1000) return `within about ${Math.max(10, Math.round(metres / 10) * 10)} m`;
  return `within about ${metres < 10_000 ? (metres / 1000).toFixed(1) : Math.round(metres / 1000)} km`;
}
