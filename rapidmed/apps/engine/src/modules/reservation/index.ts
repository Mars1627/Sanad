/**
 * Reservation: the front door of this module. Owner: Omar (Feature 1).
 * Other modules import from this file only, and never read the reservation schema.
 */
export type { DestinationAdvisor, TravelEstimate } from './destination-advisor.js';
export { type HospitalWithBeds, type IncomingReservation, ReservationApi } from './reservation.api.js';
export { ReservationModule } from './reservation.module.js';
