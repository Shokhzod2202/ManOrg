/**
 * Decided 2026-12-08 (owner): the MCP connector at https://haydar.store/mcp. ChatGPT and Claude
 * register themselves, the owner approves on the consent screen (organization, Read or Read and
 * write, areas), and the connection works like an agent key: read connections see and run only
 * read tools, write tools add and change but nothing can ever be deleted, and every tool call is
 * audited with the connection's name.
 */
import { type INestApplication } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { addDays, localDate } from '../../src/common/time';
import { seoulDay } from '../../src/mcp/tools';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let manager: Session;
let storeId: string;
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const SITE = { 'X-Forwarded-Host': 'haydar.store', 'X-Forwarded-Proto': 'https' };

const http = () => request(app.getHttpServer());
const store = () => api.as(owner, storeId);

const verifier = () => randomBytes(32).toString('base64url');
const challenge = (v: string) => createHash('sha256').update(v).digest('base64url');

let rpcId = 0;
function rpc(token: string, method: string, params?: object) {
  rpcId += 1;
  return http()
    .post('/api/v1/mcp')
    .set(SITE)
    .set('Authorization', `Bearer ${token}`)
    .set('Accept', 'application/json, text/event-stream')
    .send({ jsonrpc: '2.0', id: rpcId, method, ...(params ? { params } : {}) });
}
const call = (token: string, name: string, args: object = {}) =>
  rpc(token, 'tools/call', { name, arguments: args });
const toolNames = async (token: string) =>
  ((await rpc(token, 'tools/list').expect(200)).body.result.tools as { name: string }[]).map(
    (t) => t.name,
  );

async function register(body: object = {}) {
  return (
    await http()
      .post('/api/v1/oauth/register')
      .send({ client_name: 'Claude', redirect_uris: [REDIRECT], ...body })
      .expect(201)
  ).body as { client_id: string; client_secret?: string };
}

/** The whole sign-in, as Claude does it: register, consent, exchange the code. */
async function connect(access: 'read' | 'write', scopes: string[] = [], as = store) {
  const client = await register();
  const v = verifier();
  const approved = await as()
    .post('/oauth/authorize')
    .send({
      clientId: client.client_id,
      redirectUri: REDIRECT,
      codeChallenge: challenge(v),
      codeChallengeMethod: 'S256',
      state: 'st-1',
      access,
      scopes,
    })
    .expect(201);
  const code = new URL(approved.body.redirectTo).searchParams.get('code')!;
  const tokens = await http()
    .post('/api/v1/oauth/token')
    .type('form')
    .send({
      grant_type: 'authorization_code',
      code,
      code_verifier: v,
      redirect_uri: REDIRECT,
      client_id: client.client_id,
    })
    .expect(200);
  return { client, ...(tokens.body as { access_token: string; refresh_token: string }) };
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Store Owner');
  storeId = await api.createOrganization(owner, 'Mart', 'contractor');
  manager = await api.hireEmployee(storeId, owner, 'Manager');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('discovery', () => {
  it('names the MCP endpoint and the sign-in server on the public site', async () => {
    const as = await http()
      .get('/api/v1/.well-known/oauth-authorization-server')
      .set(SITE)
      .expect(200);
    expect(as.body).toMatchObject({
      issuer: 'https://haydar.store',
      authorization_endpoint: 'https://haydar.store/oauth/authorize',
      token_endpoint: 'https://haydar.store/api/v1/oauth/token',
      registration_endpoint: 'https://haydar.store/api/v1/oauth/register',
      code_challenge_methods_supported: ['S256'],
    });
    const pr = await http()
      .get('/api/v1/.well-known/oauth-protected-resource/mcp')
      .set(SITE)
      .expect(200);
    expect(pr.body).toMatchObject({
      resource: 'https://haydar.store/mcp',
      authorization_servers: ['https://haydar.store'],
    });
  });

  it('asks for sign-in without a token, pointing at the resource metadata', async () => {
    const res = await http()
      .post('/api/v1/mcp')
      .set(SITE)
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize' })
      .expect(401);
    expect(res.headers['www-authenticate']).toContain(
      'resource_metadata="https://haydar.store/.well-known/oauth-protected-resource/mcp"',
    );
    // A person's own sign-in token is not a connection.
    await http()
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize' })
      .expect(401);
    await http().get('/api/v1/mcp').expect(405);
  });
});

describe('Sign in with HAYDAR (OAuth 2.1, PKCE, dynamic registration)', () => {
  it('registers apps with safe redirect addresses only', async () => {
    const ok = await register();
    expect(ok.client_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(ok.client_secret).toBeUndefined();
    const bad = await http()
      .post('/api/v1/oauth/register')
      .send({ client_name: 'Evil', redirect_uris: ['http://evil.example/cb'] })
      .expect(400);
    expect(bad.body.error).toBe('invalid_redirect_uri');
    const info = await http()
      .get(`/api/v1/oauth/clients/${ok.client_id}`)
      .query({ redirect_uri: REDIRECT })
      .expect(200);
    expect(info.body).toMatchObject({ name: 'Claude', redirectUriOk: true });
    const other = await http()
      .get(`/api/v1/oauth/clients/${ok.client_id}`)
      .query({ redirect_uri: 'https://elsewhere.example/cb' })
      .expect(200);
    expect(other.body.redirectUriOk).toBe(false);
  });

  it('only the owner approves, and only to a registered address', async () => {
    const client = await register();
    const body = {
      clientId: client.client_id,
      redirectUri: REDIRECT,
      codeChallenge: challenge(verifier()),
      codeChallengeMethod: 'S256',
      access: 'read',
    };
    await api.as(manager, storeId).post('/oauth/authorize').send(body).expect(403);
    await store()
      .post('/oauth/authorize')
      .send({ ...body, redirectUri: 'https://elsewhere.example/cb' })
      .expect(400);
    const ok = await store()
      .post('/oauth/authorize')
      .send({ ...body, state: 'abc' })
      .expect(201);
    const to = new URL(ok.body.redirectTo);
    expect(`${to.origin}${to.pathname}`).toBe(REDIRECT);
    expect(to.searchParams.get('state')).toBe('abc');
    expect(to.searchParams.get('code')).toMatch(/^moc_/);
  });

  it('a code needs the right PKCE verifier and works once', async () => {
    const client = await register();
    const v = verifier();
    const approved = await store()
      .post('/oauth/authorize')
      .send({
        clientId: client.client_id,
        redirectUri: REDIRECT,
        codeChallenge: challenge(v),
        codeChallengeMethod: 'S256',
        access: 'read',
      })
      .expect(201);
    const code = new URL(approved.body.redirectTo).searchParams.get('code')!;
    const form = {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: client.client_id,
    };
    const wrong = await http()
      .post('/api/v1/oauth/token')
      .type('form')
      .send({ ...form, code_verifier: verifier() })
      .expect(400);
    expect(wrong.body.error).toBe('invalid_grant');
    const ok = await http()
      .post('/api/v1/oauth/token')
      .type('form')
      .send({ ...form, code_verifier: v })
      .expect(200);
    expect(ok.body).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'read' });
    expect(ok.body.access_token).toMatch(/^moa_/);
    expect(ok.body.refresh_token).toMatch(/^mor_/);
    await http()
      .post('/api/v1/oauth/token')
      .type('form')
      .send({ ...form, code_verifier: v })
      .expect(400);
  });

  it('confidential apps must send their secret', async () => {
    const client = await register({ token_endpoint_auth_method: 'client_secret_post' });
    expect(client.client_secret).toBeTruthy();
    const res = await http()
      .post('/api/v1/oauth/token')
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: 'x', client_id: client.client_id })
      .expect(401);
    expect(res.body.error).toBe('invalid_client');
  });

  it('refresh tokens rotate; an old one stops working', async () => {
    const c = await connect('read');
    const next = await http()
      .post('/api/v1/oauth/token')
      .type('form')
      .send({
        grant_type: 'refresh_token',
        refresh_token: c.refresh_token,
        client_id: c.client.client_id,
      })
      .expect(200);
    expect(next.body.refresh_token).not.toBe(c.refresh_token);
    await rpc(next.body.access_token, 'ping').expect(200);
    await http()
      .post('/api/v1/oauth/token')
      .type('form')
      .send({
        grant_type: 'refresh_token',
        refresh_token: c.refresh_token,
        client_id: c.client.client_id,
      })
      .expect(400);
  });
});

describe('Read connections', () => {
  let token: string;
  beforeAll(async () => {
    token = (await connect('read')).access_token;
  });

  it('speak MCP and list only read tools', async () => {
    const init = await rpc(token, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    }).expect(200);
    expect(init.body.result).toMatchObject({
      protocolVersion: '2025-06-18',
      serverInfo: { name: 'haydar' },
      capabilities: { tools: {} },
    });
    // The client's "initialized" notification gets no answer.
    await http()
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${token}`)
      .send({ jsonrpc: '2.0', method: 'notifications/initialized' })
      .expect(202);
    const names = await toolNames(token);
    expect(names).toContain('whoami');
    expect(names).toContain('list_products');
    expect(names).toContain('stock_levels');
    expect(names).toContain('list_suppliers');
    expect(names).not.toContain('create_product');
    expect(names).not.toContain('place_order');
    // A store has no customers or seller tools.
    expect(names).not.toContain('list_customers');
    expect(names).not.toContain('confirm_order');
    // Decided 2026-12-10 (owner): order processing tools are for distributors only.
    expect(names).not.toContain('process_order');
    expect(names).not.toContain('set_order_handling');
    expect(names).not.toContain('order_pick_list');
  });

  it('run read tools through the API', async () => {
    const who = await call(token, 'whoami').expect(200);
    expect(who.body.result.isError).toBe(false);
    expect(JSON.parse(who.body.result.content[0].text)).toMatchObject({
      organization: { id: storeId, name: 'Mart', type: 'contractor' },
      key: { access: 'read' },
    });
    const list = await call(token, 'list_products', { query: 'nothing-like-this' }).expect(200);
    expect(list.body.result.isError).toBe(false);
  });

  it('cannot run a write tool, nor write through the API directly', async () => {
    const res = await call(token, 'create_product', { name: 'Sneaky' }).expect(200);
    expect(res.body.error).toMatchObject({ code: -32602 });
    const direct = await http()
      .post('/api/v1/market/products')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Sneaky' })
      .expect(403);
    expect(direct.body.error.code).toBe('AGENT_READ_ONLY');
  });

  it('bad arguments come back as a tool error the AI can read', async () => {
    const res = await call(token, 'get_product', { product_id: 'not-a-uuid' }).expect(200);
    expect(res.body.result.isError).toBe(true);
    expect(res.body.result.content[0].text).toMatch(/not valid/);
  });
});

describe('Read and write connections', () => {
  let token: string;
  let connectionId: string;
  beforeAll(async () => {
    token = (await connect('write', ['catalog'])).access_token;
    const keys = await store().get('/agent-keys').expect(200);
    const c = keys.body.items.filter((k: { kind: string }) => k.kind === 'oauth').at(-1);
    connectionId = c.id;
  });

  it('list write tools in their areas only, and never a delete tool', async () => {
    const names = await toolNames(token);
    expect(names).toContain('create_product');
    expect(names).toContain('update_product');
    expect(names).not.toContain('stock_levels');
    expect(names).not.toContain('receive_stock');
    expect(names.filter((n) => /delete|remove/i.test(n))).toEqual([]);
  });

  it('create and update with If-Match; a stale version is refused', async () => {
    const created = await call(token, 'create_product', {
      name: 'Basmati rice 5 kg',
      product_code: 'RICE-5',
      barcodes: ['8801234567890'],
      price: 20000,
    }).expect(200);
    expect(created.body.result.isError).toBe(false);
    const product = JSON.parse(created.body.result.content[0].text);
    expect(product.name).toBe('Basmati rice 5 kg');
    const updated = await call(token, 'update_product', {
      product_id: product.id,
      version: product.version,
      name: 'Basmati rice 5 kg (new)',
    }).expect(200);
    expect(updated.body.result.isError).toBe(false);
    const stale = await call(token, 'update_product', {
      product_id: product.id,
      version: product.version,
      name: 'Old copy',
    }).expect(200);
    expect(stale.body.result.isError).toBe(true);
    expect(stale.body.result.content[0].text).toMatch(/read it again/);
    const barcode = await call(token, 'find_product_by_barcode', {
      barcode: '8801234567890',
    }).expect(200);
    expect(barcode.body.result.content[0].text).toContain('Basmati rice 5 kg (new)');
  });

  it('refuses a field the tool does not have, instead of dropping it (decided 2026-12-10)', async () => {
    const res = await call(token, 'create_product', {
      name: 'Grape molasses',
      price: 5600,
      sale_price: 3500,
    }).expect(200);
    expect(res.body.result.isError).toBe(true);
    expect(res.body.result.content[0].text).toContain('sale_price');
    const products = await store().get('/market/products?q=Grape').expect(200);
    expect(products.body.items).toEqual([]);
  });

  it('sets the expiry date and puts a product on sale, then ends the sale', async () => {
    const created = await call(token, 'create_product', {
      name: 'Gazoz',
      price: 850,
      expiry_date: '2099-01-15',
    }).expect(200);
    const product = JSON.parse(created.body.result.content[0].text);
    expect(product.expiryDate).toBe('2099-01-15');
    const sale = await call(token, 'set_product_sale', {
      product_id: product.id,
      sale_price: 450,
      until: '2099-01-31',
    }).expect(200);
    expect(sale.body.result.isError).toBe(false);
    const read = await store().get(`/market/products/${product.id}`).expect(200);
    expect(read.body.sale).toMatchObject({ salePrice: 450, until: '2099-01-31' });
    const moved = await call(token, 'update_product', {
      product_id: product.id,
      version: read.body.version,
      expiry_date: '2099-01-17',
    }).expect(200);
    expect(JSON.parse(moved.body.result.content[0].text).expiryDate).toBe('2099-01-17');
    const ended = await call(token, 'end_product_sale', { product_id: product.id }).expect(200);
    expect(ended.body.result.isError).toBe(false);
    const after = await store().get(`/market/products/${product.id}`).expect(200);
    expect(after.body.sale).toBeNull();
  });

  it('changes many products at once with update_products_bulk (decided 2026-12-16)', async () => {
    const make = async (name: string) =>
      JSON.parse(
        (await call(token, 'create_product', { name, price: 1000 }).expect(200)).body.result
          .content[0].text,
      ).id as string;
    const ids = [await make('Bulk lentils'), await make('Bulk chickpeas')];
    const res = await call(token, 'update_products_bulk', {
      product_ids: ids,
      halal_status: 'halal',
      available: false,
    }).expect(200);
    expect(res.body.result.isError).toBe(false);
    expect(JSON.parse(res.body.result.content[0].text)).toMatchObject({
      selected: 2,
      updated: 2,
      unchanged: 0,
    });
    const again = await call(token, 'update_products_bulk', {
      product_ids: ids,
      halal_status: 'halal',
      available: false,
    }).expect(200);
    expect(JSON.parse(again.body.result.content[0].text).updated).toBe(0);
    for (const id of ids) {
      const p = await store().get(`/market/products/${id}`).expect(200);
      expect(p.body).toMatchObject({ halalStatus: 'halal', available: false, hidden: false });
    }
  });

  it('can never delete, even straight through the API', async () => {
    const products = await store().get('/market/products').expect(200);
    const product = products.body.items[0];
    const barcode = product.barcodes[0];
    // The owner may remove a barcode; the connection may not.
    const res = await http()
      .delete(`/api/v1/market/products/${product.id}/barcodes/${barcode.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(res.body.error.code).toBe('AGENT_NO_DELETE');
  });

  it('stays in its areas', async () => {
    const res = await http()
      .get('/api/v1/market/stock')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(res.body.error.code).toBe('AGENT_SCOPE');
  });

  it('audits every tool call with the connection name, and changes as the connection', async () => {
    const rows = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.auditLog.findMany({ where: { organizationId: storeId, actorId: connectionId } }),
    );
    const calls = rows.filter((r) => r.action === 'mcp.tool_call');
    expect(calls.length).toBeGreaterThanOrEqual(4);
    expect(calls[0]).toMatchObject({ actorType: 'bot', onBehalfOf: owner.userId });
    expect(calls.map((r) => (r.after as { tool: string }).tool)).toContain('create_product');
    expect((calls[0]!.after as { connection: string }).connection).toBe('Claude');
    expect(rows.some((r) => r.entity === 'product' || r.action.startsWith('product'))).toBe(true);
  });

  it('show on the AI keys page with their level, and Revoke stops them at once', async () => {
    const keys = await store().get('/agent-keys').expect(200);
    const c = keys.body.items.find((k: { id: string }) => k.id === connectionId);
    expect(c).toMatchObject({ kind: 'oauth', app: 'Claude', access: 'write', scopes: ['catalog'] });
    await store().delete(`/agent-keys/${connectionId}`).expect(204);
    const res = await rpc(token, 'tools/list').expect(401);
    expect(res.headers['www-authenticate']).toContain('invalid_token');
  });
});

describe('a bakery connects too (decided 2026-12-25)', () => {
  it('signs in with HAYDAR, sees bakery tools only, and its tool calls are audited', async () => {
    const bakeryId = await api.createOrganization(owner, 'Connector Bakery', 'provider');
    const bakery = () => api.as(owner, bakeryId);
    const baker = await api.hireEmployee(bakeryId, owner, 'Baker');
    // Only the bakery's owner approves, as for a store.
    const client = await register();
    await api
      .as(baker, bakeryId)
      .post('/oauth/authorize')
      .send({
        clientId: client.client_id,
        redirectUri: REDIRECT,
        codeChallenge: challenge(verifier()),
        codeChallengeMethod: 'S256',
        access: 'read',
      })
      .expect(403);

    const { access_token: token } = await connect('write', [], bakery);
    const who = await call(token, 'whoami').expect(200);
    expect(who.body.result.isError).toBe(false);
    expect(JSON.parse(who.body.result.content[0].text)).toMatchObject({
      organization: { id: bakeryId, name: 'Connector Bakery', type: 'provider' },
      key: { access: 'write' },
    });
    const names = await toolNames(token);
    for (const n of ['list_orders', 'orders_due_next', 'confirm_order', 'list_deliveries']) {
      expect(names).toContain(n);
    }
    for (const n of ['create_product', 'list_promotions', 'finance_summary']) {
      expect(names).toContain(n);
    }
    // Store and distributor tools are not offered to a bakery.
    for (const n of ['place_order', 'list_suppliers', 'stock_levels', 'process_order']) {
      expect(names).not.toContain(n);
    }
    const orders = await call(token, 'orders_due_next').expect(200);
    expect(orders.body.result.isError).toBe(false);

    // It shows with the bakery's keys as a connected app, and never in the store's list.
    const keys = (await bakery().get('/agent-keys').expect(200)).body.items as {
      id: string;
      kind: string;
      app: string | null;
    }[];
    const app = keys.find((k) => k.kind === 'oauth' && k.app === 'Claude');
    expect(app).toBeDefined();
    const storeKeys = (await store().get('/agent-keys').expect(200)).body.items as {
      id: string;
    }[];
    expect(storeKeys.some((k) => k.id === app!.id)).toBe(false);

    const audit = await auditFor(app!.id, { organizationId: bakeryId, userId: owner.userId });
    expect(audit.map((a) => a.action)).toContain('mcp.tool_call');
  });
});

describe('API keys on the MCP endpoint', () => {
  it('whoami works for a key limited to some areas (decided 2026-12-08)', async () => {
    const key = (
      await store()
        .post('/agent-keys')
        .send({ name: 'Catalog bot', access: 'read', scopes: ['catalog'] })
        .expect(201)
    ).body.key as string;
    const who = await call(key, 'whoami').expect(200);
    expect(who.body.result.isError).toBe(false);
    expect(JSON.parse(who.body.result.content[0].text)).toMatchObject({
      organization: { id: storeId },
    });
    // Areas outside the key stay closed.
    const names = await toolNames(key);
    expect(names).toContain('list_products');
    expect(names).not.toContain('stock_levels');
    await http().get('/api/v1/market/stock').set('Authorization', `Bearer ${key}`).expect(403);
  });

  it('a mok_ key works as a Bearer token, with its own access level', async () => {
    const key = (
      await store().post('/agent-keys').send({ name: 'My bot', access: 'read' }).expect(201)
    ).body.key as string;
    const names = await toolNames(key);
    expect(names).toContain('list_products');
    // Decided 2026-12-17 (owner): who sells a store item, read only.
    expect(names).toContain('product_offers');
    expect(names).not.toContain('create_product');
  });

  it('an app can disconnect itself (RFC 7009)', async () => {
    const c = await connect('read');
    await rpc(c.access_token, 'ping').expect(200);
    await http()
      .post('/api/v1/oauth/revoke')
      .type('form')
      .send({ token: c.refresh_token, client_id: c.client.client_id })
      .expect(200);
    await rpc(c.access_token, 'ping').expect(401);
  });
});

describe('bringing sales in from the POS (decided 2026-12-10)', () => {
  it('records a past day by barcode once, finds misdated entries and moves them, and reports', async () => {
    const c = await connect('write');
    const json = (res: { body: { result: { isError: boolean; content: { text: string }[] } } }) => {
      expect(res.body.result.isError, res.body.result.content[0]?.text).toBe(false);
      return JSON.parse(res.body.result.content[0]!.text);
    };
    await call(c.access_token, 'create_product', {
      name: 'Ayran',
      barcodes: ['8809999999995'],
      price: 1500,
    }).expect(200);
    const day = new Date(Date.now() + 9 * 3_600_000 - 2 * 86_400_000).toISOString().slice(0, 10);
    const args = {
      kind: 'sale',
      sold_at: `${day} 10:30`,
      import_key: `pos-${day}`,
      lines: [{ barcode: '8809999999995', quantity: 4, unit_price: 1400 }],
    };
    expect(json(await call(c.access_token, 'record_stock_out', args).expect(200))).toMatchObject({
      recorded: 1,
      duplicate: false,
    });
    expect(json(await call(c.access_token, 'record_stock_out', args).expect(200))).toMatchObject({
      recorded: 0,
      duplicate: true,
    });
    // A night recorded without a time lands on today; the agent moves it.
    json(
      await call(c.access_token, 'record_stock_out', {
        kind: 'sale',
        lines: [{ barcode: '8809999999995', quantity: 2 }],
      }).expect(200),
    );
    const entries = json(await call(c.access_token, 'list_sale_entries', {}).expect(200));
    const wrong = entries.entries.find((e: { units: number }) => e.units === 2);
    json(
      await call(c.access_token, 'move_sales_to_date', {
        entry_ids: [wrong.entryId],
        sold_at: day,
        reason: 'Recorded on the wrong day',
      }).expect(200),
    );
    const report = json(
      await call(c.access_token, 'sales_report', { by: 'hour', from: day, to: day }).expect(200),
    );
    expect(report.rows[10]).toMatchObject({ total: 5600, units: 4 });
    expect(report.timeUnknown).toMatchObject({ total: 3000, units: 2 });
    // Decided 2026-12-10: how the stock stands. This store sold without ever stocking in, so the
    // assistant is told stock starts at 0 and sees the sold item as out, with an order to suggest.
    const status = json(
      await call(c.access_token, 'stock_status', { only: 'to_order' }).expect(200),
    );
    expect(status.summary).toMatchObject({ neverStocked: true, out: 1 });
    expect(status.items).toHaveLength(1);
    expect(status.items[0].suggest).toBeGreaterThan(0);
  });
});

describe('public catalog link tools (CAT-10, decided 2026-12-10)', () => {
  it('a distributor’s assistant reads and turns the link on, off and new; audited', async () => {
    const distId = await api.createOrganization(owner, 'Wholesale', 'distributor');
    const dist = () => api.as(owner, distId);
    const key = (
      await dist().post('/agent-keys').send({ name: 'Catalog bot', access: 'write' }).expect(201)
    ).body.key as string;
    const read = (await call(key, 'get_catalog_link').expect(200)).body.result;
    expect(JSON.parse(read.content[0].text)).toMatchObject({ link: null });
    const on = JSON.parse(
      (await call(key, 'set_catalog_link', { action: 'on' }).expect(200)).body.result.content[0]
        .text,
    );
    expect(on.link.path).toMatch(/^\/c\/[A-Za-z0-9_-]{38}$/);
    const again = JSON.parse(
      (await call(key, 'set_catalog_link', { action: 'on' }).expect(200)).body.result.content[0]
        .text,
    );
    expect(again.link.token).toBe(on.link.token);
    await call(key, 'set_catalog_link', { action: 'hide_prices' }).expect(200);
    expect((await dist().get('/market/catalog-link').expect(200)).body.link.showPrices).toBe(false);
    const renewed = JSON.parse(
      (await call(key, 'set_catalog_link', { action: 'new' }).expect(200)).body.result.content[0]
        .text,
    );
    expect(renewed.link.token).not.toBe(on.link.token);
    expect(renewed.link.showPrices).toBe(false);
    await call(key, 'set_catalog_link', { action: 'off' }).expect(200);
    expect((await dist().get('/market/catalog-link').expect(200)).body.link).toBeNull();
    const bad = await call(key, 'set_catalog_link', { action: 'delete' }).expect(200);
    expect(bad.body.result.isError).toBe(true);
    // A store's assistant does not get these tools.
    const storeKey = (
      await store().post('/agent-keys').send({ name: 'Store bot', access: 'write' }).expect(201)
    ).body.key as string;
    expect(await toolNames(storeKey)).not.toContain('set_catalog_link');
    const audit = await auditFor(renewed.link.id, { organizationId: distId, userId: owner.userId });
    expect(audit.map((a) => a.actorType)).toContain('bot');
  });
});

describe('promotion tools (PRM-7, decided 2026-12-10)', () => {
  it('an assistant groups stores, creates, pauses and ends a promotion; audited as the bot', async () => {
    const distId = await api.createOrganization(owner, 'Promo Wholesale', 'distributor');
    const dist = () => api.as(owner, distId);
    const key = (
      await dist().post('/agent-keys').send({ name: 'Promo bot', access: 'write' }).expect(201)
    ).body.key as string;
    const product = (
      await dist().post('/market/products').send({ name: 'Dates', anchorPrice: 9000 }).expect(201)
    ).body.id as string;
    const text = (r: { body: { result: { content: { text: string }[] } } }) =>
      JSON.parse(r.body.result.content[0]!.text);
    const grouped = text(
      await call(key, 'set_store_groups', { name: 'Halal marts', store_ids: [] }).expect(200),
    );
    expect(grouped.groups).toEqual([
      expect.objectContaining({ name: 'Halal marts', storeIds: [] }),
    ]);
    const made = text(
      await call(key, 'create_promotion', {
        title: 'New dates',
        product_ids: [product],
        group_ids: [grouped.groups[0].id],
        starts_on: seoulDay(),
        ends_on: seoulDay(3),
      }).expect(200),
    );
    expect(made.promotion).toMatchObject({ title: 'New dates', state: 'running' });
    const paused = text(
      await call(key, 'update_promotion', {
        promotion_id: made.promotion.id,
        version: made.promotion.version,
        status: 'paused',
      }).expect(200),
    );
    expect(paused.promotion.state).toBe('paused');
    const stale = await call(key, 'update_promotion', {
      promotion_id: made.promotion.id,
      version: made.promotion.version,
      title: 'Old',
    }).expect(200);
    expect(stale.body.result.isError).toBe(true);
    const nobody = await call(key, 'create_promotion', {
      title: 'Nobody',
      product_ids: [product],
      starts_on: seoulDay(),
      ends_on: seoulDay(),
    }).expect(200);
    expect(nobody.body.result.isError).toBe(true);
    await call(key, 'end_promotion', { promotion_id: made.promotion.id }).expect(200);
    const list = text(await call(key, 'list_promotions').expect(200));
    expect(list.items[0]).toMatchObject({ id: made.promotion.id, state: 'ended' });
    const audit = await auditFor(made.promotion.id, {
      organizationId: distId,
      userId: owner.userId,
    });
    expect(audit.map((a) => a.action)).toEqual([
      'promotion.create',
      'promotion.pause',
      'promotion.end',
    ]);
    expect(audit.every((a) => a.actorType === 'bot')).toBe(true);
    // A store's assistant has none of these.
    const storeKey = (
      await store()
        .post('/agent-keys')
        .send({ name: 'Store promo bot', access: 'write' })
        .expect(201)
    ).body.key as string;
    expect(await toolNames(storeKey)).not.toContain('create_promotion');
  });
});

describe('barcode and stock-in tools (decided 2026-12-11)', () => {
  it('a bakery’s assistant adds a barcode; a store’s turns on automatic stock-in', async () => {
    const bakeryId = await api.createOrganization(owner, 'Barcode Bakery', 'provider');
    const bakery = () => api.as(owner, bakeryId);
    const key = (
      await bakery().post('/agent-keys').send({ name: 'Bakery bot', access: 'write' }).expect(201)
    ).body.key as string;
    const product = (
      await bakery().post('/products').send({ name: 'Somsa', minutesPer10: 20 }).expect(201)
    ).body.id as string;
    await call(key, 'add_product_barcode', {
      product_id: product,
      barcode: '8809990001112',
    }).expect(200);
    const p = await bakery().get(`/products/${product}`).expect(200);
    expect(p.body.barcodes).toEqual([expect.objectContaining({ barcode: '8809990001112' })]);
    expect(await toolNames(key)).not.toContain('set_stock_settings');
    const storeKey = (
      await store().post('/agent-keys').send({ name: 'Stock bot', access: 'write' }).expect(201)
    ).body.key as string;
    // Decided 2026-12-13 (owner, #53): the assistant never turns Auto Stock In on for every supplier.
    await call(storeKey, 'set_stock_settings', { auto_receive_deliveries: true }).expect(200);
    let s = await store().get('/market/stock/settings').expect(200);
    expect(s.body.autoReceiveDeliveries).toBe(false);
    await call(storeKey, 'set_stock_settings', {
      auto_receive_deliveries: true,
      expiry_alert_days: [5, 2],
    }).expect(200);
    s = await store().get('/market/stock/settings').expect(200);
    expect(s.body).toEqual({
      expiryAlertDays: [5, 2],
      autoReceiveDeliveries: false,
      nearExpiryDays: null,
      posName: null,
    });
  });
});

describe('count_stock sets the shelf to the counted amount', () => {
  it('a write key can count; a read key is not offered the tool', async () => {
    const write = (
      await store().post('/agent-keys').send({ name: 'Counter', access: 'write' }).expect(201)
    ).body.key as string;
    expect(await toolNames(write)).toContain('count_stock');
    const read = (
      await store().post('/agent-keys').send({ name: 'Reader', access: 'read' }).expect(201)
    ).body.key as string;
    expect(await toolNames(read)).not.toContain('count_stock');

    const product = (
      await store()
        .post('/market/products')
        .send({ name: 'Flour', barcodes: [{ barcode: '8801000000001' }] })
        .expect(201)
    ).body.id as string;
    await store()
      .post('/market/stock/receive')
      .send({ lines: [{ productId: product, quantity: 2, unitCost: 100 }] })
      .expect(200);
    const counted = await call(write, 'count_stock', {
      lines: [{ product_id: product, counted: 9 }],
      note: 'Aisle 1',
    }).expect(200);
    expect(counted.body.result.isError, counted.body.result.content?.[0]?.text).toBe(false);
    const body = JSON.parse(counted.body.result.content[0].text) as { status: string };
    expect(body.status).toBe('approved');
    const row = (await store().get('/market/stock').expect(200)).body.items.find(
      (i: { productId: string }) => i.productId === product,
    );
    expect(row).toMatchObject({ onHand: 9, needsCount: false });

    const dated = (
      await store()
        .post('/market/products')
        .send({ name: 'Dated flour', barcodes: [{ barcode: '8801000000002' }] })
        .expect(201)
    ).body.id as string;
    await store()
      .post('/market/stock/receive')
      .send({
        lines: [
          { productId: dated, quantity: 4, expiresOn: '2027-04-01' },
          { productId: dated, quantity: 3 },
        ],
      })
      .expect(200);
    const byExpiry = await call(write, 'count_stock', {
      lines: [{ product_id: dated, counted: 11, expires_on: '2027-04-01' }],
    }).expect(200);
    expect(byExpiry.body.result.isError, byExpiry.body.result.content?.[0]?.text).toBe(false);
    const datedRow = (await store().get('/market/stock').expect(200)).body.items.find(
      (i: { productId: string }) => i.productId === dated,
    );
    // Decided 2026-12-20: a dated count is the whole shelf, so the undated 3 go to 0.
    expect(datedRow.onHand).toBe(11);
    expect(datedRow.lots).toEqual([
      expect.objectContaining({ expiresOn: '2027-04-01', quantity: 11 }),
    ]);
    expect(datedRow.needsCount).toBe(false);
  });

  it('count_stock with no date sets every batch to that total', async () => {
    const write = (
      await store().post('/agent-keys').send({ name: 'Whole shelf', access: 'write' }).expect(201)
    ).body.key as string;
    const product = (
      await store().post('/market/products').send({ name: 'Whole yogurt' }).expect(201)
    ).body.id as string;
    await store()
      .post('/market/stock/receive')
      .send({
        lines: [
          { productId: product, quantity: 40, expiresOn: '2027-03-15' },
          { productId: product, quantity: 25, expiresOn: '2027-04-15' },
        ],
      })
      .expect(200);

    const counted = await call(write, 'count_stock', {
      lines: [{ product_id: product, counted: 1 }],
    }).expect(200);
    expect(counted.body.result.isError, counted.body.result.content?.[0]?.text).toBe(false);
    const row = (await store().get('/market/stock').expect(200)).body.items.find(
      (i: { productId: string }) => i.productId === product,
    );
    expect(row.onHand).toBe(1);
    expect(row.needsCount).toBe(false);
    // Zero lots stay in the database and drop off this list, so only the remainder shows.
    expect(row.lots).toEqual([expect.objectContaining({ expiresOn: '2027-04-15', quantity: 1 })]);
    const lots = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.stockLot.findMany({ where: { productId: product } }),
    );
    expect(lots.every((l) => l.quantity >= 0)).toBe(true);
    expect(lots.reduce((s, l) => s + l.quantity, 0)).toBe(1);
  });
});

describe('order processing tools (decided 2026-12-10)', () => {
  it('a distributor’s assistant sees process, handling and pick-list tools', async () => {
    const distId = await api.createOrganization(owner, 'Processing Wholesale', 'distributor');
    const key = (
      await api
        .as(owner, distId)
        .post('/agent-keys')
        .send({ name: 'Orders bot', access: 'write' })
        .expect(201)
    ).body.key as string;
    const names = await toolNames(key);
    expect(names).toEqual(
      expect.arrayContaining(['process_order', 'set_order_handling', 'order_pick_list']),
    );
  });
});

describe('suppliers’ payments, tax invoices and details (decided 2026-12-29, issue 167)', () => {
  type Answer = { body: { result: { isError: boolean; content: { text: string }[] } } };
  const text = (res: Answer) => res.body.result.content[0]!.text;
  const json = (res: Answer) => {
    expect(res.body.result.isError, text(res)).toBe(false);
    return JSON.parse(text(res));
  };
  const day = (n: number) => addDays(localDate('Asia/Seoul'), n);
  const NUMBER = '20261228-41000012-abcd1234';
  let supplierId: string;

  beforeAll(async () => {
    supplierId = (
      await store().post('/market/custom-suppliers').send({ name: 'Global Service' }).expect(201)
    ).body.id;
  });

  it('logs a payment once for one key, and corrects it', async () => {
    const c = await connect('write');
    const use = async (name: string, args: object = {}) =>
      (await call(c.access_token, name, args).expect(200)) as Answer;
    const pay = {
      supplier_id: supplierId,
      amount: 458000,
      paid_on: day(-2),
      payment_key: 'bank-458000-1',
    };
    const early = await use('log_manual_supplier_payment', pay);
    expect(text(early)).toContain('MONEY_NOT_STARTED');
    const { version } = (
      await store().get(`/market/custom-suppliers/${supplierId}/finance`).expect(200)
    ).body;
    await store()
      .put(`/market/custom-suppliers/${supplierId}/finance/start`)
      .set('If-Match', String(version))
      .send({ startedOn: day(-10), openingBalance: 1000000 })
      .expect(200);
    const first = json(await use('log_manual_supplier_payment', pay));
    expect(json(await use('log_manual_supplier_payment', pay)).id).toBe(first.id);
    const other = await use('log_manual_supplier_payment', { ...pay, amount: 1 });
    expect(text(other)).toContain('IDEMPOTENCY_KEY_USED');
    expect(text(other)).not.toContain('read it again');
    const noKey = await use('log_manual_supplier_payment', { ...pay, payment_key: undefined });
    expect(noKey.body.result.isError).toBe(true);
    const list = json(await use('manual_supplier_payments', { supplier_id: supplierId }));
    expect(list).toMatchObject({ owed: 542000 });
    expect(list.entries).toHaveLength(1);
    json(
      await use('change_manual_supplier_payment', {
        supplier_id: supplierId,
        payment_id: first.id,
        version: list.entries[0].version,
        amount: 442000,
      }),
    );
    expect(json(await use('manual_supplier_balances')).items).toMatchObject([
      { supplierId, name: 'Global Service', owed: 558000 },
    ]);
  });

  it('files a tax invoice once, and compares', async () => {
    const c = await connect('write');
    const add = () =>
      call(c.access_token, 'add_tax_invoice', {
        supplier_kind: 'manual',
        supplier_id: supplierId,
        issued_on: day(-1),
        supply_amount: 400000,
        vat: 40000,
        approval_number: NUMBER,
      }).expect(200) as unknown as Promise<Answer>;
    json(await add());
    const again = await add();
    expect(text(again)).toContain('ALREADY_FILED');
    expect(text(again)).not.toContain('read it again');
    const seen = json(
      (await call(c.access_token, 'tax_invoices', { from: day(-10), to: day(0) }).expect(
        200,
      )) as Answer,
    );
    expect(seen.suppliers).toMatchObject([
      {
        supplier_kind: 'manual',
        supplier_id: supplierId,
        paid: 442000,
        invoiced: 440000,
        difference: 2000,
        invoices: [{ approvalNumber: '2026122841000012ABCD1234', hasFile: false }],
      },
    ]);
  });

  // Decided 2026-12-30 (owner, issue 209): a price list never makes products in the store.
  it('imports a price list, links an item, and reports what the POS has', async () => {
    const c = await connect('write');
    const use = async (name: string, args: object = {}) =>
      (await call(c.access_token, name, args).expect(200)) as Answer;
    const rows = [
      { name: 'Кефир 1 л', barcodes: ['4600000009010'], price: 2_400, unit: 'piece' },
      { name: 'Сыр', product_code: 'G-9', category: 'Молоко', units_per_box: 6, price: 30_000 },
    ];
    const products = async () =>
      (await store().get('/market/products?limit=100').expect(200)).body.items.length;
    const before = await products();
    const send = () =>
      use('import_manual_supplier_items', { supplier_id: supplierId, items: rows });
    expect(json(await send())).toMatchObject({ added: 2, linked: 0 });
    expect(json(await send())).toMatchObject({ added: 0, updated: 0, unchanged: 2 });
    expect(await products()).toBe(before);

    const list = json(await use('manual_supplier_items', { supplier_id: supplierId }));
    const cheese = list.items.find((i: { name: string }) => i.name === 'Сыр');
    expect(cheese).toMatchObject({ code: 'G-9', category: 'Молоко' });
    expect(cheese).not.toHaveProperty('product_id');
    const productId = (
      await store()
        .post('/market/products')
        .send({ name: 'Cheese', barcodes: [{ barcode: '8800000099011' }] })
        .expect(201)
    ).body.id;
    json(
      await use('link_manual_supplier_item', {
        supplier_id: supplierId,
        item_id: cheese.id,
        version: cheese.version,
        product_id: productId,
      }),
    );

    const report = { products: [{ barcode: '8800000099011' }, { barcode: '4600000009010' }] };
    expect(text(await use('report_pos_products', report))).toContain('NO_POS');
    expect(json(await use('set_stock_settings', { pos_name: 'UP Solution' })).posName).toBe(
      'UP Solution',
    );
    expect(json(await use('report_pos_products', report))).toMatchObject({
      registered: 1,
      already: 0,
      unknown: ['4600000009010'],
    });
    expect(json(await use('unregistered_products'))).toMatchObject({ posName: 'UP Solution' });
    json(await use('set_stock_settings', { pos_name: null }));
  });

  it('fills in the business details it read', async () => {
    const c = await connect('write');
    const read = async () =>
      json(
        (await call(c.access_token, 'manual_supplier_details', {
          supplier_id: supplierId,
        }).expect(200)) as Answer,
      );
    const { version } = await read();
    json(
      (await call(c.access_token, 'set_manual_supplier_details', {
        supplier_id: supplierId,
        version,
        business_number: '123-45-67890',
      }).expect(200)) as Answer,
    );
    expect(await read()).toMatchObject({
      details: { businessNumber: '123-45-67890', address: null },
      documents: [],
    });
  });

  it('a connection for orders only never sees the money', async () => {
    const orders = await connect('write', ['orders']);
    const names = await toolNames(orders.access_token);
    expect(names).toContain('manual_supplier_details');
    for (const n of ['manual_supplier_balances', 'log_manual_supplier_payment', 'tax_invoices'])
      expect(names).not.toContain(n);
    const direct = (token: string, path: string) =>
      http()
        .get(`/api/v1${path}`)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', storeId);
    await direct(orders.access_token, '/market/custom-suppliers').expect(200);
    await direct(orders.access_token, '/market/custom-suppliers/balances').expect(403);
    const money = await connect('read', ['finance']);
    await direct(money.access_token, '/market/custom-suppliers/balances').expect(200);
    await direct(money.access_token, '/market/custom-suppliers').expect(403);
    expect(await toolNames(money.access_token)).toEqual(
      expect.arrayContaining(['tax_invoices', 'manual_supplier_payments']),
    );
  });
});
