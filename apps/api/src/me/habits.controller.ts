import { Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import { type RecordHabitInput, recordHabitSchema } from './habits';
import { HabitsService } from './habits.service';

/** Decided 2026-12-10 (owner): smart defaults learn each person's choices, per organization. */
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

  @Delete()
  @RequireOrg()
  clear(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.habits.clear(user, org);
  }
}
