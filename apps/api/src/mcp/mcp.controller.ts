import { Body, Controller, Delete, Get, Post, Req, Res } from '@nestjs/common';
import { type Request, type Response } from 'express';
import { isAgentKey } from '../agents/agent-keys.service';
import { AppError } from '../common/errors';
import { Public } from '../common/request-context';
import { McpService } from './mcp.service';
import { publicUrl } from './public-url';

/**
 * Decided 2026-12-08 (owner): https://haydar.store/mcp, the one URL people paste into ChatGPT or
 * Claude as a custom connector. The store app's server forwards /mcp to /api/v1/mcp here. Signs in
 * with a connection's access token (Sign in with HAYDAR) or an owner-made mok_ API key.
 */
@Controller('mcp')
export class McpController {
  constructor(private readonly mcp: McpService) {}

  @Post()
  @Public()
  async post(@Req() req: Request, @Res() res: Response, @Body() body: unknown) {
    const challenge = `Bearer resource_metadata="${publicUrl(req)}/.well-known/oauth-protected-resource/mcp"`;
    const m = /^Bearer\s+(\S+)$/i.exec(req.header('authorization') ?? '');
    if (!m?.[1] || !isAgentKey(m[1])) {
      res.setHeader('WWW-Authenticate', challenge);
      res.status(401).json({ error: 'invalid_token', error_description: 'Sign in with HAYDAR.' });
      return;
    }
    let caller;
    try {
      const port = req.socket.localPort;
      caller = await this.mcp.caller(m[1], `http://127.0.0.1:${port}`);
    } catch (e) {
      if (e instanceof AppError && e.getStatus() === 401) {
        res.setHeader(
          'WWW-Authenticate',
          `${challenge}, error="invalid_token", error_description="${e.message.replace(/"/g, "'")}"`,
        );
        res.status(401).json({ error: 'invalid_token', error_description: e.message });
        return;
      }
      throw e;
    }
    const batch = Array.isArray(body);
    const messages = batch ? (body as unknown[]) : [body];
    const answers: object[] = [];
    for (const msg of messages) {
      const a = await this.mcp.handle(caller, msg);
      if (a) answers.push(a);
    }
    if (!answers.length) {
      // Only notifications or responses: accepted, nothing to say.
      res.status(202).end();
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(batch ? answers : answers[0]);
  }

  /** No server-sent event stream: every answer comes back on the POST. */
  @Get()
  @Public()
  stream(@Res() res: Response) {
    notAllowed(res);
  }

  /** No sessions to end: the server keeps none. */
  @Delete()
  @Public()
  end(@Res() res: Response) {
    notAllowed(res);
  }
}

function notAllowed(res: Response) {
  res.setHeader('Allow', 'POST');
  res.status(405).json({ error: 'method_not_allowed', error_description: 'Use POST.' });
}
