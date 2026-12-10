import { Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { Errors } from '../common/errors';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import {
  type DeleteHabitsInput,
  deleteHabitsSchema,
  forgetHabitSchema,
  type HabitKey,
  type RecordHabitInput,
  recordHabitSchema,
  type RestoreHabitsInput,
  restoreHabitsSchema,
} from './habits';
import { HabitsService } from './habits.service';

/**
 * Decided 2026-12-10 (owner): smart defaults learn each person's choices, per organization.
 * SDD-1 to SDD-7: there is no one-tap clear; deleting goes through Recently deleted (30 days).
 */
@Controller('me/habits')
export class HabitsController {
  constructor(private readonly habits: HabitsService) {}

  @Get()
  @RequireOrg()
  list(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.habits.list(user, org);
  }

  @Post()
  @HttpCode(200)
  @RequireOrg()
  record(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(recordHabitSchema) body: RecordHabitInput,
  ) {
    return this.habits.record(user, org, body);
  }

  @Post('forget')
  @HttpCode(200)
  @RequireOrg()
  forget(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(forgetHabitSchema) body: { key: HabitKey },
  ) {
    return this.habits.forget(user, org, body.key);
  }

  @Post('delete')
  @HttpCode(200)
  @RequireOrg()
  remove(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(deleteHabitsSchema) body: DeleteHabitsInput,
  ) {
    return this.habits.remove(user, org, body);
  }

  /**
   * SDD-4: the old one-tap clear (still in deployed screens) no longer deletes anything; it
   * points to the new way. Kept so an older screen gets a clear answer, not a 404.
   */
  @Delete()
  @RequireOrg()
  clear() {
    throw Errors.validation({
      confirm: ['Deleting learned data now needs DELETE and your password. Reload the page.'],
    });
  }

  @Get('deleted')
  @RequireOrg()
  deleted(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.habits.deleted(user, org);
  }

  @Post('restore')
  @HttpCode(200)
  @RequireOrg()
  restore(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(restoreHabitsSchema) body: RestoreHabitsInput,
  ) {
    return this.habits.restore(user, org, body.scope);
  }
}
