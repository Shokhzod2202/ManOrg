import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../common/request-context';
import { ZodBody } from '../common/zod';
import { AnnouncementsService, type ConsentInput, consentSchema } from './announcements.service';

const receiptSchema = z.strictObject({ event: z.enum(['seen', 'clicked', 'dismissed']) });

/** Store platform M5: notices and ads people see, and their consent to ads. */
@Controller('announcements')
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get()
  feed(@CurrentUser() user: AuthUser) {
    return this.announcements.feed(user);
  }

  @Post(':id/receipts')
  @HttpCode(204)
  async receipt(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(receiptSchema) body: z.infer<typeof receiptSchema>,
  ): Promise<void> {
    await this.announcements.receipt(user, id, body.event);
  }

  @Get('consents')
  consents(@CurrentUser() user: AuthUser) {
    return this.announcements.consents(user);
  }

  @Put('consents')
  setConsent(@CurrentUser() user: AuthUser, @ZodBody(consentSchema) body: ConsentInput) {
    return this.announcements.setConsent(user, body);
  }
}
