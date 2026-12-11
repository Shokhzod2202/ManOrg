import { Module } from '@nestjs/common';
import { AnnouncementsModule } from '../announcements/announcements.module';
import { AuthModule } from '../auth/auth.module';
import { PlatformAdminController } from './platform-admin.controller';
import { PlatformAdminGuard } from './platform-admin.guard';
import { InsightsService } from './insights.service';
import { PlatformAdminService } from './platform-admin.service';
import { SupportService } from './support.service';

/** Store platform M0: system admin console API. */
@Module({
  imports: [AuthModule, AnnouncementsModule],
  controllers: [PlatformAdminController],
  providers: [PlatformAdminService, PlatformAdminGuard, SupportService, InsightsService],
  exports: [SupportService],
})
export class PlatformAdminModule {}
