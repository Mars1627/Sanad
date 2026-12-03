import { Module } from '@nestjs/common';
import { AmbulancesController } from './ambulances.controller.js';

/** Fleet tracking (SAD Table 7). Not part of Milestone 3, so it is a stub. */
@Module({
  controllers: [AmbulancesController],
})
export class FleetModule {}
