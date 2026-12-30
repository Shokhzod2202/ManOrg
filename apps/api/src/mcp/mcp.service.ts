import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AgentKeysService, type ResolvedAgent } from '../agents/agent-keys.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors';
import { DatabaseService } from '../database/database.service';
import { LINKED_ACCESS_PREFIX } from '../agents/connection-tokens';
import { type ApiCall, describeTool, type OrgType, type Tool, TOOLS, visibleTools } from './tools';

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

/** One business the connection works in, as its own connection there. */
export interface Member {
  agent: ResolvedAgent;
  organizationId: string;
  name: string;
  type: OrgType;
}

export interface Caller {
  token: string;
  /** The businesses this connection works in; one unless it is a linked connection. */
  members: Member[];
  /** Decided 2026-12-08 (owner): several businesses; every tool then names one. */
  linked: boolean;
  /** Where this API answers, for the tool's own request (the same process). */
  apiOrigin: string;
}

/** The argument that names the business on a linked connection's tools. */
export const ORG_ARG = 'organization_id';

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

  /** Who the token stands for, in each of its businesses. Throws 401 for a bad token. */
  async caller(token: string, apiOrigin: string): Promise<Caller> {
    const linked = token.startsWith(LINKED_ACCESS_PREFIX);
    const agents = linked ? await this.keys.resolveLinked(token) : [await this.keys.resolve(token)];
    const members: Member[] = [];
    for (const agent of agents) {
      const organizationId = agent.user.agentKey.organizationId;
      const org = await this.db.run({ organizationId, userId: agent.user.userId }, (tx) =>
        tx.organization.findUniqueOrThrow({
          where: { id: organizationId },
          select: { name: true, type: true },
        }),
      );
      members.push({ agent, organizationId, name: org.name, type: org.type as OrgType });
    }
    return { token, members, linked, apiOrigin };
  }

  /** The tools one business may use: its access, areas and type. */
  private memberTools(m: Member): Tool[] {
    const k = m.agent.user.agentKey;
    return visibleTools(k.access, k.scopes ?? [], m.type);
  }

  /** Every tool at least one of the connection's businesses may use, in the usual order. */
  tools(c: Caller): Tool[] {
    const names = new Set(c.members.flatMap((m) => this.memberTools(m).map((t) => t.name)));
    return TOOLS.filter((t) => names.has(t.name));
  }

  /** A tool as the AI sees it; on a linked connection every tool but whoami names the business. */
  private describe(c: Caller, t: Tool) {
    const d = describeTool(t);
    if (!c.linked || t.name === 'whoami') return d;
    const schema = d.inputSchema as {
      properties: Record<string, unknown>;
      required?: string[];
    };
    const businesses = c.members.map((m) => `${m.organizationId} = ${m.name}`).join('; ');
    return {
      ...d,
      inputSchema: {
        ...schema,
        properties: {
          [ORG_ARG]: {
            type: 'string',
            format: 'uuid',
            description: `Which business to act in (from whoami): ${businesses}.`,
          },
          ...schema.properties,
        },
        required: [ORG_ARG, ...(schema.required ?? [])],
      },
    };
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
    const k = c.members[0]!.agent.user.agentKey;
    const write = c.members.some((x) => x.agent.user.agentKey.access === 'write');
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
            ...(c.linked
              ? [
                  `This connection works in ${c.members.length} businesses (${c.members.map((x) => x.name).join(', ')}). Every tool but whoami needs organization_id: the business to act in.`,
                ]
              : []),
            write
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
        return { tools: this.tools(c).map((t) => this.describe(c, t)) };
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
    const raw = (params.arguments ?? {}) as Record<string, unknown>;
    if (c.linked && tool.name === 'whoami') return this.whoamiAll(c, tool);
    let member = c.members[0]!;
    if (c.linked) {
      const named = c.members.find((x) => x.organizationId === raw[ORG_ARG]);
      const list = c.members.map((x) => `${x.organizationId} (${x.name})`).join(', ');
      if (!named) {
        return toolText(
          `Say which business with organization_id: one of ${list}. Call whoami for details.`,
          true,
        );
      }
      if (!this.memberTools(named).some((t) => t.name === tool.name)) {
        return toolText(
          `${tool.name} does not work for ${named.name} (${typeWord(named.type)}) with this connection's access and areas.`,
          true,
        );
      }
      member = named;
    }
    const { [ORG_ARG]: _org, ...rest } = raw;
    // Decided 2026-12-10 (owner): a field the tool does not have is refused by name, never
    // dropped quietly, so an assistant cannot report a change that was not made.
    const args = tool.input.strict().safeParse(rest);
    if (!args.success) {
      return toolText(
        `The arguments are not valid: ${z.prettifyError(args.error).replace(/\n/g, '; ')}`,
        true,
      );
    }
    const call = tool.call(args.data);
    const res = await this.request(c, member, call);
    await this.log(member, tool, call, res.status);
    if (!res.ok) return toolText(failure(res.status, res.body), true);
    const got = tool.pick ? tool.pick(res.body) : res.body;
    const body =
      res.etag && got && typeof got === 'object' && !Array.isArray(got)
        ? { ...(got as object), etag: res.etag }
        : got;
    return toolText(body === null ? 'Done.' : JSON.stringify(body, null, 1), false);
  }

  /** whoami on a linked connection: every business it works in, each with its own answer. */
  private async whoamiAll(c: Caller, tool: Tool) {
    const call = tool.call({});
    const organizations: unknown[] = [];
    for (const m of c.members) {
      const res = await this.request(c, m, call);
      await this.log(m, tool, call, res.status);
      organizations.push(
        res.ok
          ? res.body
          : {
              organization: { id: m.organizationId, name: m.name },
              error: failure(res.status, res.body),
            },
      );
    }
    return toolText(
      JSON.stringify(
        {
          organizations,
          rules: [
            'This connection works in every business listed. Pass organization_id on every other tool to say which one.',
            'Each business keeps its own rules: what one allows does not carry over to another.',
          ],
        },
        null,
        1,
      ),
      false,
    );
  }

  /** The tool's request to this API, with the connection's own token and the member's business. */
  private async request(c: Caller, member: Member, call: ApiCall) {
    const url = new URL(`${c.apiOrigin}/api/v1${call.path}`);
    for (const [k, v] of Object.entries(call.query ?? {})) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
    const headers: Record<string, string> = {
      authorization: `Bearer ${c.token}`,
      'x-organization-id': member.organizationId,
      accept: 'application/json',
    };
    if (call.body !== undefined) headers['content-type'] = 'application/json';
    if (call.ifMatch !== undefined) headers['if-match'] = String(call.ifMatch);
    if (call.idempotencyKey) headers['idempotency-key'] = call.idempotencyKey;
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
  private async log(m: Member, tool: Tool, call: ApiCall, status: number) {
    const k = m.agent.user.agentKey;
    await this.db.run({ organizationId: k.organizationId, userId: m.agent.user.userId }, (tx) =>
      this.audit.record(tx, {
        organizationId: k.organizationId,
        actor: { type: 'bot', id: k.id, onBehalfOf: m.agent.user.userId },
        action: 'mcp.tool_call',
        entity: 'agent_key',
        entityId: k.id,
        after: {
          connection: k.name,
          kind: m.agent.kind,
          ...(m.agent.linkedId ? { linked: m.agent.linkedId } : {}),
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
  // Already saved: reading it again and retrying would not help.
  const saved = e?.code === 'ALREADY_FILED' || e?.code === 'IDEMPOTENCY_KEY_USED';
  if ((status === 409 && !saved) || status === 412) {
    parts.push('Someone changed it since you read it: read it again and use the new version.');
  }
  return parts.join(' ');
}

const typeWord = (t: OrgType) =>
  t === 'provider' ? 'a bakery' : t === 'contractor' ? 'a store' : 'a distributor';
