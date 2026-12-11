import { Module } from '@nestjs/common';
import { OrderAutomationController } from './order-automation.controller';
import { OrderAutomationService } from './order-automation.service';
import { OrderProcessingController } from './order-processing.controller';
import { OrderProcessingService } from './order-processing.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  controllers: [OrdersController, OrderAutomationController, OrderProcessingController],
  providers: [OrdersService, OrderAutomationService, OrderProcessingService],
  exports: [OrdersService, OrderAutomationService],
})
export class OrdersModule {}
