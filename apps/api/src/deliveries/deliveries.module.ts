import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module';
import { DeliveriesController } from './deliveries.controller';
import { DeliveriesService } from './deliveries.service';
import { DeliveryRouteService } from './delivery-route.service';
import { DueNextService } from './due-next.service';
import { WallLinksController } from './wall-links.controller';
import { WallLinksService } from './wall-links.service';

@Module({
  imports: [FinanceModule],
  controllers: [DeliveriesController, WallLinksController],
  providers: [DeliveriesService, DeliveryRouteService, DueNextService, WallLinksService],
  exports: [DueNextService, DeliveriesService],
})
export class DeliveriesModule {}
