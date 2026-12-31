import { describe, expect, it } from 'vitest';
import { bare, keepLink, peekLink, takeLink, targetOf } from './links';

const ORG = '0198c0de-0000-7000-8000-000000000001';

describe('links into the app', () => {
  it('open the same page as the website, in the organization they name', () => {
    expect(targetOf(`https://haydar.store/app/orders?date=2026-12-29&org=${ORG}`)).toEqual({
      site: 'store',
      org: ORG,
      path: '/app/orders?date=2026-12-29',
    });
    expect(targetOf('/bakery/app/shifts')).toEqual({
      site: 'producer',
      org: null,
      path: '/app/shifts',
    });
    expect(targetOf('haydar://app/tasks')).toEqual({ site: null, org: null, path: '/app/tasks' });
  });

  it('never carry a sign-in code, another website or an unknown page', () => {
    expect(targetOf('https://haydar.store/app#signin=u.code').path).toBe('/app');
    for (const bad of [
      'https://haydar.store/client/scan',
      'haydar://settings/x',
      '//evil.example/app/../x',
      'https://haydar.store/app/x?next=<script>',
      'http://[',
    ])
      expect(targetOf(bad).path, bad).toMatch(/^\/app(?:$|\/x\?next=%3Cscript%3E$)/);
    expect(targetOf('https://haydar.store/app/orders?org=1%20or%201').org).toBeNull();
  });

  it('wait for sign-in and open once', () => {
    keepLink(targetOf('/app/orders'));
    expect(peekLink()?.path).toBe('/app/orders');
    expect(takeLink()?.path).toBe('/app/orders');
    expect(takeLink()).toBeNull();
    expect(bare('/app/orders?date=1#x')).toBe('/app/orders');
  });
});
