import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { HandoffService } from '../auth/handoff.service';
import { type AuthUser, CurrentUser } from '../common/request-context';
import { ZodBody } from '../common/zod';
import {
  type LastOrganizationInput,
  lastOrganizationSchema,
  type SupplierOrderInput,
  supplierOrderSchema,
  type UpdateMeInput,
  updateMeSchema,
} from './me.schemas';
import {
  AccountDeletionService,
  type DeleteAccountInput,
  deleteAccountSchema,
} from './account-deletion.service';
import { MAX_AVATAR_BYTES, MeService } from './me.service';

@Controller('me')
export class MeController {
  constructor(
    private readonly me: MeService,
    private readonly handoffs: HandoffService,
    private readonly deletion: AccountDeletionService,
  ) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.me.get(user);
  }

  @Patch()
  update(@CurrentUser() user: AuthUser, @ZodBody(updateMeSchema) body: UpdateMeInput) {
    return this.me.update(user, body);
  }

  /** Remembers the organization opened last, for both apps (decided 2026-12-06). */
  @Put('last-organization')
  @HttpCode(204)
  async setLastOrganization(
    @CurrentUser() user: AuthUser,
    @ZodBody(lastOrganizationSchema) body: LastOrganizationInput,
  ): Promise<void> {
    await this.me.setLastOrganization(user, body.organizationId);
  }

  /** Saves this person's order of suppliers for one organization (decided 2026-12-07). */
  @Put('supplier-order')
  @HttpCode(204)
  async setSupplierOrder(
    @CurrentUser() user: AuthUser,
    @ZodBody(supplierOrderSchema) body: SupplierOrderInput,
  ): Promise<void> {
    await this.me.setSupplierOrder(user, body);
  }

  /** Decided 2026-11-25: each person can set a profile picture. */
  @Post('avatar')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_AVATAR_BYTES, files: 1 } }))
  setAvatar(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.me.setAvatar(user, file);
  }

  @Delete('avatar')
  removeAvatar(@CurrentUser() user: AuthUser) {
    return this.me.removeAvatar(user);
  }

  /** Decided 2026-12-29 (issue 140): a one-time code that opens the other app signed in. */
  @Post('session-handoff')
  createHandoff(@CurrentUser() user: AuthUser) {
    return this.handoffs.create(user);
  }

  /** Ends every session on every device, this one too. */
  @Post('sign-out-everywhere')
  @HttpCode(204)
  async signOutEverywhere(@CurrentUser() user: AuthUser): Promise<void> {
    await this.me.signOutEverywhere(user);
  }

  /** Decided 2026-12-29 (owner): what deleting the account would end, read before asking for it. */
  @Get('deletion')
  deletionCheck(@CurrentUser() user: AuthUser) {
    return this.deletion.check(user);
  }

  /** Deletes the person's own account (required by the App Store and Google Play). */
  @Post('delete')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  deleteAccount(
    @CurrentUser() user: AuthUser,
    @ZodBody(deleteAccountSchema) body: DeleteAccountInput,
  ) {
    return this.deletion.delete(user, body);
  }
}
