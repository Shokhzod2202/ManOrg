import { type Request } from 'express';
import { env } from '../config/env';

/**
 * The public site the connector is reached at (https://haydar.store): MCP_PUBLIC_URL, or the host
 * the web server forwarded. The store app's server forwards /mcp, /.well-known and /api/v1 here.
 */
export function publicUrl(req: Request): string {
  const fixed = env().MCP_PUBLIC_URL;
  if (fixed) return fixed.replace(/\/+$/, '');
  const proto = (req.header('x-forwarded-proto') ?? req.protocol ?? 'http').split(',')[0]!.trim();
  const host = (req.header('x-forwarded-host') ?? req.header('host') ?? 'localhost')
    .split(',')[0]!
    .trim();
  return `${proto}://${host}`;
}

/** The MCP endpoint, which is also the OAuth "resource" a token is for. */
export const mcpUrl = (req: Request) => `${publicUrl(req)}/mcp`;
