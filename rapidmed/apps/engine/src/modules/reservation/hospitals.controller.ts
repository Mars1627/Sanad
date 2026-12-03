import { Body, Controller, Get, Header, Param, Put } from '@nestjs/common';
import { type HospitalCapacity, type HospitalListResponse, ShortId, UpdateCapacityRequest } from '@rapidmed/contracts';
import { problems } from '../../platform/http/problem.js';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { type AuthUser, canSeeHospital, CurrentUser, Roles } from '../access/index.js';
import { ReservationService } from './reservation.service.js';

@Controller('hospitals')
export class HospitalsController {
  constructor(private readonly reservations: ReservationService) {}

  /** GET /api/v1/hospitals (supervisor): every hospital with its beds (US-10). */
  @Roles('supervisor')
  @Get()
  @Header('Cache-Control', 'no-store')
  async list(): Promise<HospitalListResponse> {
    return { hospitals: await this.reservations.listHospitals() };
  }

  /** GET /api/v1/hospitals/{id}/capacity (coordinator of that hospital, or supervisor). US-06. */
  @Roles('coordinator', 'supervisor')
  @Get(':id/capacity')
  @Header('Cache-Control', 'no-store')
  capacity(@Param('id', new ZodPipe(ShortId)) hospitalId: string, @CurrentUser() user: AuthUser): Promise<HospitalCapacity> {
    if (!canSeeHospital(user, hospitalId)) throw problems.forbidden('You can only see your own hospital.');
    return this.reservations.capacity(hospitalId);
  }

  /** PUT /api/v1/hospitals/{id}/capacity (coordinator of that hospital): set available beds of one type. US-06. */
  @Roles('coordinator')
  @Put(':id/capacity')
  update(
    @Param('id', new ZodPipe(ShortId)) hospitalId: string,
    @Body(new ZodPipe(UpdateCapacityRequest)) body: UpdateCapacityRequest,
    @CurrentUser() user: AuthUser,
  ): Promise<HospitalCapacity> {
    if (!canSeeHospital(user, hospitalId)) throw problems.forbidden('You can only change your own hospital.');
    return this.reservations.updateCapacity(hospitalId, body.bed_type, body.available, user.username);
  }
}
