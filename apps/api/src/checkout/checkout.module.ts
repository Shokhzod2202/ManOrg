import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import {
  ClientAuthController,
  ClientController,
  ClientGuestController,
  ClientJoinPreviewController,
} from '../client/client.controller';
import { MembershipService } from './membership.service';
import { ClientService } from '../client/client.service';
import { BankSmsController } from './bank-sms.controller';
import { BankSmsService } from './bank-sms.service';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';
import { AskStoreService } from './ask-store.service';
import { ClientChatService } from './client-chat.service';
import { CouponOrdersService } from './coupon-orders.service';
import { PickupOrdersService } from './pickup-orders.service';
import { PayLaterService } from './pay-later.service';
import { SpeakerController, SpeakerLinkController } from './speaker.controller';
import { SpeakerService } from './speaker.service';
import { UnregisteredScansService } from './unregistered-scans.service';

/** Decided 2026-12-09 (docs/client/MANUAL.md): clients and Handheld Checkout. */
@Module({
  imports: [AuthModule],
  controllers: [
    ClientAuthController,
    ClientJoinPreviewController,
    ClientGuestController,
    ClientController,
    CheckoutController,
    BankSmsController,
    SpeakerController,
    SpeakerLinkController,
  ],
  providers: [
    ClientService,
    CheckoutService,
    AskStoreService,
    MembershipService,
    ClientChatService,
    CouponOrdersService,
    PickupOrdersService,
    BankSmsService,
    UnregisteredScansService,
    PayLaterService,
    SpeakerService,
  ],
  exports: [UnregisteredScansService, PayLaterService, MembershipService],
})
export class CheckoutModule {}
