import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import {
  ClientAuthController,
  ClientController,
  ClientJoinPreviewController,
} from '../client/client.controller';
import { ClientService } from '../client/client.service';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';

/** Decided 2026-12-09 (docs/client/MANUAL.md): clients and Handheld Checkout. */
@Module({
  imports: [AuthModule],
  controllers: [
    ClientAuthController,
    ClientJoinPreviewController,
    ClientController,
    CheckoutController,
  ],
  providers: [ClientService, CheckoutService],
})
export class CheckoutModule {}
