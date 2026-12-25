import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { IfMatchVersion } from '../common/if-match';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  type CreateMemberInput,
  type HandOverInput,
  type PasswordCheckInput,
  passwordCheckSchema,
  handOverSchema,
  createMemberSchema,
  type InviteMemberInput,
  inviteMemberSchema,
  type ListMembersInput,
  listMembersSchema,
  type UpdateMemberInput,
  updateMemberSchema,
} from './members.schemas';
import { InvitesService } from './invites.service';
import { MembersService } from './members.service';

@Controller('members')
@RequireOrg('members.manage')
export class MembersController {
  constructor(
    private readonly members: MembersService,
    private readonly invites: InvitesService,
  ) {}

  @Get()
  @RequireOrg('members.read')
  list(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(listMembersSchema) query: ListMembersInput,
  ) {
    return this.members.list(user, org, query);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createMemberSchema) body: CreateMemberInput,
  ) {
    return this.members.create(user, org, body);
  }

  /**
   * Decided 2026-12-12 (owner): Add by email. An email with an account is added at once; one
   * without gets an emailed one-time invite link. Only owners add or invite admins.
   */
  @Post('invite')
  invite(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(inviteMemberSchema) body: InviteMemberInput,
  ) {
    return this.invites.invite(user, org, body);
  }

  /** Invites still waiting for the person to accept. */
  @Get('invites')
  listInvites(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.invites.list(user, org);
  }

  /** Cancel an invite; its link stops working. */
  @Post('invites/:id/revoke')
  @HttpCode(200)
  revokeInvite(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.invites.revoke(user, org, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateMemberSchema) body: UpdateMemberInput,
  ) {
    return this.members.update(user, org, id, version, body);
  }

  /**
   * Decided 2026-11-28: take a person out of shifts, teams, tasks, ingredient ordering and the
   * products they log, or hand all of it to another employee (toUserId). History never changes.
   */
  @Post(':id/hand-over')
  @HttpCode(200)
  handOver(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(handOverSchema) body: HandOverInput,
  ) {
    return this.members.handOver(user, org, id, body);
  }

  /** Decided 2026-11-30: undo a removal within 3 days. */
  @Post(':id/restore')
  @HttpCode(200)
  restore(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.members.restore(user, org, id);
  }

  /** Decided 2026-11-27: an owner makes another member an owner too. */
  @Post(':id/owner')
  @HttpCode(200)
  shareOwnership(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(passwordCheckSchema) body: PasswordCheckInput,
  ) {
    return this.members.shareOwnership(user, org, id, body.password);
  }

  /** Decided 2026-12-10 (owner, ORG-8): make them an owner and step down, in one step. */
  @Post(':id/transfer-ownership')
  @HttpCode(200)
  transferOwnership(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(passwordCheckSchema) body: PasswordCheckInput,
  ) {
    return this.members.transferOwnership(user, org, id, body.password);
  }

  /**
   * An owner stops being an owner (themselves; at least one owner stays), or, within 3 days, the
   * owner who made someone an owner undoes it (decided 2026-11-30).
   */
  @Delete(':id/owner')
  leaveOwnership(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.members.leaveOwnership(user, org, id);
  }
}
