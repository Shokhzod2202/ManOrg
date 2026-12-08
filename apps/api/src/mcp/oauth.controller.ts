import { Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import { type Request, type Response } from 'express';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  Public,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import { approveSchema, type ApproveInput, OAuthError, OAuthService } from './oauth.service';
import { mcpUrl, publicUrl } from './public-url';

/** Form or JSON bodies, as plain strings (the token endpoint takes form posts, RFC 6749). */
function fields(body: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (body && typeof body === 'object') {
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v;
    }
  }
  return out;
}

function basicAuth(req: Request): string | null {
  const m = /^Basic\s+(\S+)$/i.exec(req.header('authorization') ?? '');
  return m?.[1] ?? null;
}

async function answer(res: Response, run: () => Promise<unknown>, okStatus = 200) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const body = await run();
    if (body === undefined) res.status(200).json({});
    else res.status(okStatus).json(body);
  } catch (e) {
    if (e instanceof OAuthError) {
      if (e.status === 401) res.setHeader('WWW-Authenticate', 'Basic realm="haydar"');
      res.status(e.status).json({ error: e.error, error_description: e.description });
      return;
    }
    throw e;
  }
}

/**
 * Decided 2026-12-08 (owner): "Sign in with HAYDAR" for ChatGPT and Claude (OAuth 2.1 with PKCE
 * and dynamic client registration). The store app's server forwards /.well-known here, and its
 * /oauth/authorize page is the consent screen.
 */
@Controller()
export class OAuthController {
  constructor(private readonly oauth: OAuthService) {}

  /** RFC 8414: where to sign in, register and get tokens. */
  @Get('.well-known/oauth-authorization-server')
  @Public()
  metadata(@Req() req: Request) {
    const base = publicUrl(req);
    return {
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/api/v1/oauth/token`,
      registration_endpoint: `${base}/api/v1/oauth/register`,
      revocation_endpoint: `${base}/api/v1/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      revocation_endpoint_auth_methods_supported: [
        'none',
        'client_secret_post',
        'client_secret_basic',
      ],
      scopes_supported: ['read', 'write'],
      service_documentation: `${base}/connect-ai`,
    };
  }

  /** Some apps look for the OpenID name of the same document. */
  @Get('.well-known/openid-configuration')
  @Public()
  openid(@Req() req: Request) {
    return this.metadata(req);
  }

  /** RFC 9728 for the /mcp resource (the path the MCP specification asks for). */
  @Get('.well-known/oauth-protected-resource/mcp')
  @Public()
  resourceForMcp(@Req() req: Request) {
    return this.resource(req);
  }

  /** RFC 9728: the MCP endpoint, and the server that signs people in for it. */
  @Get('.well-known/oauth-protected-resource')
  @Public()
  resource(@Req() req: Request) {
    return {
      resource: mcpUrl(req),
      authorization_servers: [publicUrl(req)],
      scopes_supported: ['read', 'write'],
      bearer_methods_supported: ['header'],
      resource_name: 'HAYDAR',
      resource_documentation: `${publicUrl(req)}/connect-ai`,
    };
  }

  /** RFC 7591: ChatGPT or Claude registers itself. */
  @Post('oauth/register')
  @Public()
  register(@Body() body: unknown, @Res() res: Response) {
    return answer(res, () => this.oauth.register(body), 201);
  }

  /** The consent screen's first call: which app asks, and whether its address checks out. */
  @Get('oauth/clients/:id')
  @Public()
  client(@Param('id') id: string, @Query('redirect_uri') redirect?: string) {
    return this.oauth.client(id, redirect);
  }

  /** The owner approves on the consent screen; the browser is sent back to the app. */
  @Post('oauth/authorize')
  @RequireOrg('agentKeys.manage')
  approve(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(approveSchema) body: ApproveInput,
  ) {
    return this.oauth.approve(user, org, body);
  }

  @Post('oauth/token')
  @Public()
  token(@Req() req: Request, @Body() body: unknown, @Res() res: Response) {
    return answer(res, () => this.oauth.token(fields(body), basicAuth(req)));
  }

  @Post('oauth/revoke')
  @Public()
  revoke(@Req() req: Request, @Body() body: unknown, @Res() res: Response) {
    return answer(res, () => this.oauth.revoke(fields(body), basicAuth(req)));
  }
}
