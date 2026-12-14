import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { env } from '../config/env';
import {
  backfillProductThumbs,
  loadProductImageKeys,
  thumbCountLine,
} from './product-thumb-backfill';
import { StorageService } from './storage.service';

/**
 * Decided 2026-12-14: optional, off unless PRODUCT_THUMB_BACKFILL=true. It never blocks startup
 * and never runs in tests. A failure is one line with no keys and no connection string.
 */
@Injectable()
export class ProductThumbBackfill implements OnApplicationBootstrap {
  private readonly logger = new Logger(ProductThumbBackfill.name);

  constructor(private readonly storage: StorageService) {}

  onApplicationBootstrap(): void {
    const e = env();
    if (e.NODE_ENV === 'test' || e.PRODUCT_THUMB_BACKFILL !== 'true') return;
    void this.run();
  }

  private async run(): Promise<void> {
    try {
      const keys = await loadProductImageKeys();
      const counts = await backfillProductThumbs(this.storage, keys);
      this.logger.log(thumbCountLine(counts));
    } catch {
      this.logger.error('Product thumbnail backfill failed.');
    }
  }
}
