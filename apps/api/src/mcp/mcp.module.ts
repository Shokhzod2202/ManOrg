import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { McpController } from './mcp.controller';
import { McpService } from './mcp.service';
import { OAuthController } from './oauth.controller';
import { OAuthService } from './oauth.service';

/** Decided 2026-12-08 (owner): the MCP connector for ChatGPT and Claude, and its sign-in. */
@Module({
  imports: [AgentsModule],
  controllers: [McpController, OAuthController],
  providers: [McpService, OAuthService],
})
export class McpModule {}
