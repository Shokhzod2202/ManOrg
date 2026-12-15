import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import {
  ClientAuthController,
  ClientController,
  ClientGuestController,
  ClientJoinPreviewController,
} from '../client/client.controller';
import { ClientService } from '../client/client.service';
import { BankSmsController } from './bank-sms.controller';
import { BankSmsService } from './bank-sms.service';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';
import { ClientChatService } from './client-chat.service';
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
  ],
  providers: [
    ClientService,
    CheckoutService,
    ClientChatService,
    BankSmsService,
    UnregisteredScansService,
  ],
  exports: [UnregisteredScansService],
})
export class CheckoutModule {}
