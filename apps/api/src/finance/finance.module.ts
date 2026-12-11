import { Module } from '@nestjs/common';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { PaymentRequestsController } from './payment-requests.controller';
import { PaymentRequestsService } from './payment-requests.service';

@Module({
  controllers: [FinanceController, PaymentRequestsController],
  providers: [FinanceService, PaymentRequestsService],
  exports: [FinanceService, PaymentRequestsService],
})
export class FinanceModule {}
