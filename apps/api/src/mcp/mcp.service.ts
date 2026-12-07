import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AgentKeysService, type ResolvedAgent } from '../agents/agent-keys.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors';
import { DatabaseService } from '../database/database.service';
import { type ApiCall, describeTool, type OrgType, type Tool, visibleTools } from './tools';

/** MCP protocol versions this server speaks, newest first. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

/** A result over this size is cut, so one call cannot flood the AI's context. */
const MAX_RESULT_CHARS = 100_000;

interface RpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface Caller {
  token: string;
  agent: ResolvedAgent;
  type: OrgType;
  /** Where this API answers, for the tool's own request (the same process). */
  apiOrigin: string;
}

const rpcError = (id: RpcRequest['id'], code: number, message: string) => ({
  jsonrpc: '2.0' as const,
  id: id ?? null,
  error: { code, message },
});

/**
 * Decided 2026-12-08 (owner): the MCP server at https://haydar.store/mcp (Streamable HTTP, JSON
 * answers, no session). It only describes and calls tools; each tool call is a request to this
 * API's own /api/v1 endpoint with the connection's token, so there is no second copy of any
 * business rule, and every call is written to the audit log with the connection's name.
 */
@Injectable()
export class McpService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly keys: AgentKeysService,
  ) {}

  /** Who the token stands for, and its organization's type. Throws 401 for a bad token. */
  async caller(token: string, apiOrigin: string): Promise<Caller> {
    const agent = await this.keys.resolve(token);
    const org = await this.db.run(
      { organizationId: agent.user.agentKey.organizationId, userId: agent.user.userId },
      (tx) =>
        tx.organization.findUniqueOrThrow({
          where: { id: agent.user.agentKey.organizationId },
          select: { type: true },
        }),
    );
    return { token, agent, type: org.type as OrgType, apiOrigin };
  }

  tools(c: Caller): Tool[] {
    const k = c.agent.user.agentKey;
    return visibleTools(k.access, k.scopes ?? [], c.type);
  }

  /** Answers one JSON-RPC message; null for a notification (no answer). */
  async handle(c: Caller, msg: unknown): Promise<object | null> {
    if (!msg || typeof msg !== 'object' || (msg as RpcRequest).jsonrpc !== '2.0') {
      return rpcError(null, -32600, 'Not a JSON-RPC 2.0 message.');
    }
    const m = msg as RpcRequest;
    if (typeof m.method !== 'string') {
      // A response from the client (we never ask it anything): nothing to answer.
      return null;
    }
    const isNotification = m.id === undefined;
    if (isNotification) return null;
    try {
      const result = await this.dispatch(c, m);
      return { jsonrpc: '2.0', id: m.id, result };
    } catch (e) {
      if (e instanceof RpcFailure) return rpcError(m.id, e.code, e.message);
      if (e instanceof AppError) return rpcError(m.id, -32000, e.message);
      throw e;
    }
  }

  private async dispatch(c: Caller, m: RpcRequest): Promise<object> {
    const k = c.agent.user.agentKey;
    switch (m.method) {
      case 'initialize': {
        // Counted like any request, so a loop of reconnects is limited too.
        this.keys.count(k.id);
        const asked = typeof m.params?.protocolVersion === 'string' ? m.params.protocolVersion : '';
        return {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'haydar', title: 'HAYDAR', version: '1.0.0' },
          instructions: [
            'HAYDAR (ManOrg) runs bakeries, stores and distributors in Korea. Call whoami first.',
            k.access === 'write'
              ? 'This connection may read, add and change. It can never delete anything.'
              : 'This connection may only read.',
            'Dates are YYYY-MM-DD in Asia/Seoul; money is in Korean won.',
            'To change an existing record, read it first and pass its version; if the change is refused because someone changed it, read it again.',
          ].join(' '),
        };
      }
      case 'ping':
        return {};
      case 'tools/list':
        this.keys.count(k.id);
        return { tools: this.tools(c).map(describeTool) };
      case 'tools/call':
        return this.callTool(c, m.params ?? {});
      default:
        throw new RpcFailure(-32601, `Unknown method: ${m.method}`);
    }
  }

  private async callTool(c: Caller, params: Record<string, unknown>) {
    const name = typeof params.name === 'string' ? params.name : '';
    const tool = this.tools(c).find((t) => t.name === name);
    if (!tool) {
      // A write tool on a read connection, or a tool outside its areas, does not exist for it.
      throw new RpcFailure(-32602, `Unknown tool: ${name || '(none)'}`);
    }
    const args = tool.input.safeParse(params.arguments ?? {});
    if (!args.success) {
      return toolText(
        `The arguments are not valid: ${z.prettifyError(args.error).replace(/\n/g, '; ')}`,
        true,
      );
    }
    const call = tool.call(args.data);
    const res = await this.request(c, call);
    await this.log(c, tool, call, res.status);
    if (!res.ok) return toolText(failure(res.status, res.body), true);
    const body =
      res.etag && res.body && typeof res.body === 'object' && !Array.isArray(res.body)
        ? { ...(res.body as object), etag: res.etag }
        : res.body;
    return toolText(body === null ? 'Done.' : JSON.stringify(body, null, 1), false);
  }

  /** The tool's request to this API, with the connection's own token and organization. */
  private async request(c: Caller, call: ApiCall) {
    const url = new URL(`${c.apiOrigin}/api/v1${call.path}`);
    for (const [k, v] of Object.entries(call.query ?? {})) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
    const headers: Record<string, string> = {
      authorization: `Bearer ${c.token}`,
      'x-organization-id': c.agent.user.agentKey.organizationId,
      accept: 'application/json',
    };
    if (call.body !== undefined) headers['content-type'] = 'application/json';
    if (call.ifMatch !== undefined) headers['if-match'] = String(call.ifMatch);
    const r = await fetch(url, {
      method: call.method,
      headers,
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
    });
    const text = await r.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    return { ok: r.ok, status: r.status, body, etag: r.headers.get('etag') };
  }

  /** Every tool call goes in the audit log, as the connection, on behalf of the owner. */
  private async log(c: Caller, tool: Tool, call: ApiCall, status: number) {
    const k = c.agent.user.agentKey;
    await this.db.run({ organizationId: k.organizationId, userId: c.agent.user.userId }, (tx) =>
      this.audit.record(tx, {
        organizationId: k.organizationId,
        actor: { type: 'bot', id: k.id, onBehalfOf: c.agent.user.userId },
        action: 'mcp.tool_call',
        entity: 'agent_key',
        entityId: k.id,
        after: {
          connection: k.name,
          kind: c.agent.kind,
          tool: tool.name,
          method: call.method,
          path: call.path,
          status,
        },
      }),
    );
  }
}

class RpcFailure extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

function toolText(text: string, isError: boolean) {
  const cut =
    text.length > MAX_RESULT_CHARS
      ? `${text.slice(0, MAX_RESULT_CHARS)}\n… (cut: ask for less, for example with a search or a shorter date range)`
      : text;
  return { content: [{ type: 'text', text: cut }], isError };
}

/** The API's error, worded for the AI. */
function failure(status: number, body: unknown): string {
  const e = (body as { error?: { code?: string; message?: string; fields?: unknown } } | null)
    ?.error;
  const parts = [`Refused (${status}${e?.code ? ` ${e.code}` : ''}): ${e?.message ?? 'error'}`];
  if (e?.fields && Object.keys(e.fields).length) parts.push(`Fields: ${JSON.stringify(e.fields)}`);
  if (status === 409 || status === 412) {
    parts.push('Someone changed it since you read it: read it again and use the new version.');
  }
  return parts.join(' ');
}
