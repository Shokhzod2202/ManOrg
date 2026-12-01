import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Put,
} from '@nestjs/common';
import { z } from 'zod';
import { Errors } from '../common/errors';
import { IfMatchVersion } from '../common/if-match';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  orgCan,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  type AddPunchInput,
  addPunchSchema,
  type ChangeRequestInput,
  changeRequestSchema,
  type DecisionInput,
  decisionSchema,
  type EditPunchInput,
  editPunchSchema,
  listChangeRequestsSchema,
  type PunchInput,
  punchSchema,
  type RangeInput,
  rangeSchema,
  type SetShiftsInput,
  setShiftsSchema,
} from './shifts.schemas';
import { ShiftsService } from './shifts.service';

const employeeQuery = z.object({ employee_id: z.uuid().optional() });
const idempotencyKey = z.string().min(8).max(100).optional();

@Controller()
export class ShiftsController {
  constructor(private readonly shifts: ShiftsService) {}

  @Get('shifts')
  @RequireOrg()
  listPlans(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(employeeQuery) query: z.infer<typeof employeeQuery>,
  ) {
    return this.shifts.listPlans(user, org, query.employee_id);
  }

  @Put('shifts')
  @RequireOrg('shifts.set')
  setPlan(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(setShiftsSchema) body: SetShiftsInput,
  ) {
    return this.shifts.setPlan(user, org, body);
  }

  /** Spec section 9: the phone entered the bakery's geofence; should it prompt Start Shift? */
  @Post('punch/arrival')
  @HttpCode(200)
  @RequireOrg('punch.self')
  arrival(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.shifts.arrival(user, org);
  }

  @Get('punch/card')
  @RequireOrg('punch.self')
  card(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.shifts.card(user, org);
  }

  @Post('punch')
  @HttpCode(200)
  @RequireOrg('punch.self')
  punch(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(punchSchema) body: PunchInput,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    const parsed = idempotencyKey.safeParse(key);
    if (!parsed.success)
      throw Errors.badRequest(
        'INVALID_IDEMPOTENCY_KEY',
        'Idempotency-Key must be 8 to 100 characters.',
      );
    return this.shifts.punch(user, org, body, parsed.data);
  }

  @Get('punch')
  @RequireOrg()
  history(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(rangeSchema) query: RangeInput,
  ) {
    return this.shifts.history(user, org, query);
  }

  @Patch('punch/:id')
  @RequireOrg('punch.edit')
  editPunch(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(editPunchSchema) body: EditPunchInput,
  ) {
    return this.shifts.editPunch(user, org, id, version, body);
  }

  /** Decided 2026-12-01: delete a punch an admin added (If-Match with its version). */
  @Delete('punch/:id')
  @RequireOrg('punch.edit')
  @HttpCode(204)
  async deletePunch(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
  ) {
    await this.shifts.deletePunch(user, org, id, version);
  }

  @Post('punch-events')
  @RequireOrg('punch.edit')
  addPunch(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(addPunchSchema) body: AddPunchInput,
  ) {
    return this.shifts.addPunch(user, org, body);
  }

  @Post('punch-change-requests')
  @RequireOrg('punch.requestChange')
  requestChange(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(changeRequestSchema) body: ChangeRequestInput,
  ) {
    return this.shifts.requestChange(user, org, body);
  }

  @Get('punch-change-requests')
  @RequireOrg()
  listRequests(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(listChangeRequestsSchema) query: z.infer<typeof listChangeRequestsSchema>,
  ) {
    return this.shifts.listRequests(user, org, query.status);
  }

  @Post('punch-change-requests/:id/decision')
  @HttpCode(200)
  @RequireOrg('punch.edit')
  decide(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(decisionSchema) body: DecisionInput,
  ) {
    return this.shifts.decide(user, org, id, body);
  }

  @Get('dashboard/shifts')
  @RequireOrg('shifts.read')
  dashboard(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(rangeSchema) query: RangeInput,
  ) {
    return this.shifts.dashboard(user, org, query, false);
  }

  /**
   * Decided 2026-11-30: with all=true, everyone's shifts when the organization lets employees see
   * them ("All employees' shifts" in Employee access), else only the caller's; `scope` says which.
   */
  @Get('dashboard/me')
  @RequireOrg()
  async myDashboard(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(rangeSchema) query: RangeInput,
    @Query('all') all?: string,
  ) {
    const everyone = all === 'true' && orgCan(org, 'shifts.read');
    const res = await this.shifts.dashboard(
      user,
      org,
      { ...query, employee_id: undefined },
      !everyone,
    );
    return { ...res, scope: everyone ? 'all' : 'own' };
  }
}
