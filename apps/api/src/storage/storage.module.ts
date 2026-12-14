import { Global, Module } from '@nestjs/common';
import { FilesController } from './files.controller';
import { ProductThumbBackfill } from './product-thumb-job';
import { StorageService } from './storage.service';

@Global()
@Module({
  controllers: [FilesController],
  providers: [StorageService, ProductThumbBackfill],
  exports: [StorageService],
})
export class StorageModule {}
