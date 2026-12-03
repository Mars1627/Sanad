import { z } from 'zod';
import { IsoDateTime, LatLon, ShortId } from './common.js';

/**
 * Ambulance positions and push registration (US-10, US-12, ASR-6).
 * Both wait until after Milestone 3, so these endpoints are stubs for now.
 */

/** POST /api/v1/ambulances/{id}/positions (paramedic), every 5 s. */
export const PositionHeartbeat = LatLon.extend({ recorded_at: IsoDateTime });
export type PositionHeartbeat = z.infer<typeof PositionHeartbeat>;

export const AmbulanceStatus = z.object({
  ambulance_id: ShortId,
  call_sign: z.string(),
  status: z.enum(['available', 'en_route', 'at_hospital', 'offline']),
  position: LatLon.nullable(),
  last_seen_at: IsoDateTime.nullable(),
  /** True after 30 s with no heartbeat. */
  connection_lost: z.boolean(),
});
export type AmbulanceStatus = z.infer<typeof AmbulanceStatus>;

/** GET /api/v1/ambulances (supervisor). */
export const AmbulanceListResponse = z.object({ ambulances: z.array(AmbulanceStatus) });
export type AmbulanceListResponse = z.infer<typeof AmbulanceListResponse>;

/** PUT /api/v1/devices/{id}/push-registration (paramedic). */
export const PushRegistrationRequest = z.object({
  registration_token: z.string().min(1).max(4096),
});
export type PushRegistrationRequest = z.infer<typeof PushRegistrationRequest>;

/** POST /api/v1/devices/{id}/revoke (supervisor). */
export const DeviceRevokedResponse = z.object({
  device_id: z.string(),
  keys_revoked_at: IsoDateTime,
});
export type DeviceRevokedResponse = z.infer<typeof DeviceRevokedResponse>;
