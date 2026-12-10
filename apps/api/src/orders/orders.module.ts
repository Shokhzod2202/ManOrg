import { Module } from '@nestjs/common';
import { OrderAutomationController } from './order-automation.controller';
import { OrderAutomationService } from './order-automation.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  controllers: [OrdersController, OrderAutomationController],
  providers: [OrdersService, OrderAutomationService],
  exports: [OrdersService, OrderAutomationService],
})
export class OrdersModule {}
