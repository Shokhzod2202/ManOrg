import { Controller, Get } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ActionsService } from './actions.service';

@Controller()
export class ActionsController {
  constructor(private readonly actions: ActionsService) {}

  /** Today's "Actions needed": what waits for the caller's decision in this organization. */
  @Get('actions')
  @RequireOrg()
  list(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.actions.list(user, org);
  }
}
