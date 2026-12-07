import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { JoinLinksController } from './join-links.controller';
import { JoinLinksService } from './join-links.service';
import { WorkplaceController } from './workplace.controller';
import { WorkplaceService } from './workplace.service';

/** Store platform (docs/store/DESIGN.md): the store and distributor app's API under /market. */
@Module({
  controllers: [CatalogController, InventoryController, WorkplaceController, JoinLinksController],
  providers: [CatalogService, InventoryService, WorkplaceService, JoinLinksService],
  exports: [InventoryService],
})
export class MarketModule {}
