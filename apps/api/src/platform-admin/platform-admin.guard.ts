import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Errors } from '../common/errors';
import { type AppRequest } from '../common/request-context';
import { DatabaseService } from '../database/database.service';

/**
 * Store platform M0: only a person with an active platform_admins row may use /platform-admin.
 * API keys and the AI bot never can. Anyone else gets 404, so the console's existence reveals
 * nothing. The database checks the same row again in its policies (app_platform_admin()).
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly db: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AppRequest>();
    const user = req.user;
    if (!user) throw Errors.unauthenticated();
    if (user.agentKey || user.viaBot) throw Errors.notFound('Page');
    const admin = await this.db.run({ organizationId: null, userId: user.userId }, (tx) =>
      tx.platformAdmin.findUnique({ where: { userId: user.userId } }),
    );
    if (!admin || admin.revokedAt) throw Errors.notFound('Page');
    return true;
  }
}
