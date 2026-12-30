import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module';
import { OrderAutomationController } from './order-automation.controller';
import { OrderAutomationService } from './order-automation.service';
import { OrderProcessingController } from './order-processing.controller';
import { OrderProcessingService } from './order-processing.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { StoreCreditController } from './store-credit.controller';
import { StoreCreditService } from './store-credit.service';

@Module({
  imports: [FinanceModule],
  controllers: [
    OrdersController,
    OrderAutomationController,
    OrderProcessingController,
    StoreCreditController,
  ],
  providers: [OrdersService, OrderAutomationService, OrderProcessingService, StoreCreditService],
  exports: [OrdersService, OrderAutomationService],
})
export class OrdersModule {}
