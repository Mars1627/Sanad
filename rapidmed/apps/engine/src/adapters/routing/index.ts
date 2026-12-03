/** Routing adapter: the front door. Owner: Omar (Feature 1). Only adapters may call outside services. */
export { RoutingModule } from './routing.module.js';
export { TRAVEL_TIME_PORT, type TravelTime, type TravelTimePort, type TravelTimeRequest } from './travel-time.port.js';
