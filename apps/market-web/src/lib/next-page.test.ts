import { describe, expect, it } from 'vitest';
import { isJoinPath, joinPath, nextQuery, safeNext } from './next-page';

describe('safeNext (decided 2026-12-07)', () => {
  it('keeps this app’s connect page', () => {
    expect(safeNext('/connect?to=abc-1&key=Zx_9-k&auto=1')).toBe(
      '/connect?to=abc-1&key=Zx_9-k&auto=1',
    );
  });
  it('keeps the AI app consent screen (decided 2026-12-08)', () => {
    const q = new URLSearchParams({
      client_id: 'c1',
      redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
      scope: 'read write',
    });
    expect(safeNext(`/oauth/authorize?${q}`)).toBe(`/oauth/authorize?${q}`);
    expect(safeNext('/oauth/authorize/../x?a=1')).toBeNull();
  });
  it('keeps the staff invite link, so its code survives sign-up and sign-in (2026-12-12)', () => {
    const id = '3f2b8a1c-9d4e-4f5a-8b6c-7d8e9f0a1b2c';
    expect(joinPath(id)).toBe(`/join?org=${id}`);
    expect(safeNext(joinPath(id))).toBe(`/join?org=${id}`);
    expect(isJoinPath(joinPath(id))).toBe(true);
    expect(nextQuery(joinPath(id), '&')).toBe(`&next=%2Fjoin%3Forg%3D${id}`);
    // An emailed invite's link keeps its one-time code too.
    const code = 'Ab3_-xYz0123456789Q';
    expect(joinPath(id, code)).toBe(`/join?org=${id}&invite=${code}`);
    expect(safeNext(joinPath(id, code))).toBe(joinPath(id, code));
    expect(isJoinPath(joinPath(id, code))).toBe(true);
    for (const bad of [
      'join',
      '/join',
      '/join?org=abc',
      '/join?org=',
      `/join?org=${id}&x=1`,
      `/join?org=${id}&invite=short`,
      `/join?org=${id}&invite=${'a'.repeat(20)}&x=1`,
      `//join?org=${id}`,
    ])
      expect(safeNext(bad)).toBeNull();
  });
  it('drops anything else', () => {
    for (const bad of [
      null,
      '',
      '/app',
      '//evil.example/connect?x',
      'https://evil.example',
      '/connect?to=a b',
      '/connect?x=<script>',
    ])
      expect(safeNext(bad)).toBeNull();
  });
  it('builds the query for links', () => {
    expect(nextQuery('/connect?to=a&key=b')).toBe('?next=%2Fconnect%3Fto%3Da%26key%3Db');
    expect(nextQuery('/connect?to=a', '&')).toBe('&next=%2Fconnect%3Fto%3Da');
    expect(nextQuery(null)).toBe('');
  });
});
