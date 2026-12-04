import { Controller, Get, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { type AuthUser, CurrentUser } from '../common/request-context';
import { ZodQuery } from '../common/zod';
import { PlatformAdminGuard } from './platform-admin.guard';
import {
  type ListAccessLogInput,
  listAccessLogSchema,
  type ListOrganizationsInput,
  listOrganizationsSchema,
  type ListUsersInput,
  listUsersSchema,
} from './platform-admin.schemas';
import { PlatformAdminService } from './platform-admin.service';

/** Store platform M0: the system admin console's read-only API (docs/STORE-PLATFORM.md). */
@UseGuards(PlatformAdminGuard)
@Controller('platform-admin')
export class PlatformAdminController {
  constructor(private readonly admin: PlatformAdminService) {}

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.admin.me(user);
  }

  @Get('overview')
  overview(@CurrentUser() user: AuthUser) {
    return this.admin.overview(user);
  }

  @Get('organizations')
  listOrganizations(
    @CurrentUser() user: AuthUser,
    @ZodQuery(listOrganizationsSchema) query: ListOrganizationsInput,
  ) {
    return this.admin.listOrganizations(user, query);
  }

  @Get('organizations/:id')
  getOrganization(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.admin.getOrganization(user, id);
  }

  @Get('users')
  listUsers(@CurrentUser() user: AuthUser, @ZodQuery(listUsersSchema) query: ListUsersInput) {
    return this.admin.listUsers(user, query);
  }

  @Get('users/:id')
  getUser(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.admin.getUser(user, id);
  }

  @Get('access-log')
  accessLog(
    @CurrentUser() user: AuthUser,
    @ZodQuery(listAccessLogSchema) query: ListAccessLogInput,
  ) {
    return this.admin.listAccessLog(user, query);
  }
}
