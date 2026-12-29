import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { HandoffService } from './handoff.service';
import { PasswordResetService } from './password-reset.service';
import { TelegramSignInService } from './telegram-signin.service';
import { TokensService } from './tokens.service';

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokensService,
    PasswordResetService,
    TelegramSignInService,
    HandoffService,
  ],
  exports: [TokensService, PasswordResetService, HandoffService],
})
export class AuthModule {}
