import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

/** Store platform (docs/STORE-PLATFORM.md): the store and distributor app's API under /market. */
@Module({
  controllers: [CatalogController, InventoryController],
  providers: [CatalogService, InventoryService],
  exports: [InventoryService],
})
export class MarketModule {}
