import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TelegramAuthService } from './telegram-auth.service';
import { TelegramAuthController, TelegramController } from './telegram.controller';
import { TelegramService } from './telegram.service';

@Module({
  imports: [AuthModule],
  controllers: [TelegramController, TelegramAuthController],
  providers: [TelegramService, TelegramAuthService],
  exports: [TelegramService],
})
export class TelegramModule {}
