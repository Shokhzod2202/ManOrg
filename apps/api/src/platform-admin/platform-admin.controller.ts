import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AnnouncementsService } from '../announcements/announcements.service';
import { IfMatchVersion } from '../common/if-match';
import { type Pagination, paginationSchema } from '../common/pagination';
import { type AuthUser, CurrentUser } from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import { PlatformAdminGuard } from './platform-admin.guard';
import {
  type GrantAccessInput,
  grantAccessSchema,
  type ListClientsInput,
  listClientsSchema,
  restoreOrganizationSchema,
  type ListAccessLogInput,
  listAccessLogSchema,
  type ListOrganizationsInput,
  listOrganizationsSchema,
  type ListUsersInput,
  listUsersSchema,
  type CreateAnnouncementInput,
  createAnnouncementSchema,
  type SetSubscriptionInput,
  setSubscriptionSchema,
  type SuspendInput,
  suspendSchema,
  transferOwnerSchema,
  type UpdateAnnouncementInput,
  updateAnnouncementSchema,
  type UpsertPlanInput,
  upsertPlanSchema,
} from './platform-admin.schemas';
import { InsightsService } from './insights.service';
import { PlatformAdminService } from './platform-admin.service';
import { SupportService } from './support.service';

/** Store platform M0: the system admin console's read-only API (docs/store/DESIGN.md). */
@UseGuards(PlatformAdminGuard)
@Controller('platform-admin')
export class PlatformAdminController {
  constructor(
    private readonly admin: PlatformAdminService,
    private readonly support: SupportService,
    private readonly announcements: AnnouncementsService,
    private readonly insights: InsightsService,
  ) {}

  @Get('stats')
  stats(@CurrentUser() user: AuthUser) {
    return this.insights.stats(user);
  }

  @Get('organizations/:id/insights')
  organizationInsights(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.insights.organization(user, id);
  }

  @Post('organizations/:id/restore')
  @HttpCode(200)
  restoreOrganization(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(restoreOrganizationSchema) body: { reason: string },
  ) {
    return this.support.restoreOrganization(user, id, body.reason);
  }

  @Post('organizations/:id/access')
  @HttpCode(200)
  grantAccess(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(grantAccessSchema) body: GrantAccessInput,
  ) {
    return this.support.grantAccess(user, id, body);
  }

  @Get('clients')
  listClients(@CurrentUser() user: AuthUser, @ZodQuery(listClientsSchema) query: ListClientsInput) {
    return this.insights.listClients(user, query);
  }

  @Get('clients/:userId')
  getClient(@CurrentUser() user: AuthUser, @Param('userId', new ParseUUIDPipe()) userId: string) {
    return this.insights.getClient(user, userId);
  }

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

  // ---------------------------------------------------------------- M5: plans and support

  @Get('plans')
  plans(@CurrentUser() user: AuthUser) {
    return this.support.listPlans(user);
  }

  @Put('plans/:code')
  upsertPlan(
    @CurrentUser() user: AuthUser,
    @Param('code') code: string,
    @ZodBody(upsertPlanSchema) body: UpsertPlanInput,
  ) {
    return this.support.upsertPlan(user, code, body);
  }

  @Put('organizations/:id/subscription')
  setSubscription(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(setSubscriptionSchema) body: SetSubscriptionInput,
  ) {
    return this.support.setSubscription(user, id, body);
  }

  @Post('organizations/:id/suspension')
  @HttpCode(200)
  suspend(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(suspendSchema) body: SuspendInput,
  ) {
    return this.support.suspend(user, id, body);
  }

  @Post('organizations/:id/owner')
  @HttpCode(200)
  transferOwner(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(transferOwnerSchema) body: { userId: string },
  ) {
    return this.support.transferOwnership(user, id, body.userId);
  }

  @Post('users/:id/sign-out-everywhere')
  @HttpCode(200)
  signOutEverywhere(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.support.signOutEverywhere(user, id);
  }

  @Post('users/:id/password-reset')
  @HttpCode(202)
  passwordReset(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.support.sendPasswordReset(user, id);
  }

  // ---------------------------------------------------------------- M5: announcements and ads

  @Get('announcements')
  listAnnouncements(@CurrentUser() user: AuthUser, @ZodQuery(paginationSchema) query: Pagination) {
    return this.announcements.list(user, query);
  }

  @Post('announcements')
  createAnnouncement(
    @CurrentUser() user: AuthUser,
    @ZodBody(createAnnouncementSchema) body: CreateAnnouncementInput,
  ) {
    return this.announcements.create(user, body);
  }

  @Patch('announcements/:id')
  updateAnnouncement(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateAnnouncementSchema) body: UpdateAnnouncementInput,
  ) {
    return this.announcements.update(user, id, version, body);
  }

  @Get('announcements/:id/stats')
  announcementStats(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.announcements.stats(user, id);
  }
}
