import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  type AuthUser,
  CurrentUser,
  OptionalCurrentOrg,
  OptionalOrg,
  type OrgContext,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import { type AcceptInviteInput, acceptInviteSchema } from '../members/members.schemas';
import { InvitesService } from '../members/invites.service';
import {
  type CreateOrganizationInput,
  createOrganizationSchema,
  type SearchOrganizationsInput,
  searchOrganizationsSchema,
} from './organizations.schemas';
import { OrganizationsService } from './organizations.service';

@Controller('organizations')
export class OrganizationsController {
  constructor(
    private readonly organizations: OrganizationsService,
    private readonly invites: InvitesService,
  ) {}

  @Get()
  search(
    @CurrentUser() user: AuthUser,
    @ZodQuery(searchOrganizationsSchema) query: SearchOrganizationsInput,
  ) {
    return this.organizations.search(user, query);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @ZodBody(createOrganizationSchema) body: CreateOrganizationInput,
  ) {
    return this.organizations.create(user, body);
  }

  @Post(':id/applications')
  @OptionalOrg('organization.apply')
  apply(
    @CurrentUser() user: AuthUser,
    @OptionalCurrentOrg() org: OrgContext | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.organizations.apply(user, org, id);
  }

  /** Decided 2026-12-12 (owner): join with the one-time link from an emailed invite. */
  @Post(':id/invites/accept')
  @HttpCode(200)
  acceptInvite(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(acceptInviteSchema) body: AcceptInviteInput,
  ) {
    return this.invites.accept(user, id, body);
  }
}
