import type { Page, Route } from '@playwright/test';

/**
 * Issue #52: a signed-in store admin with a week of sales, served from the browser so the phone
 * layout tests need no API or database. Anything not listed answers an empty list.
 */
export const THEMES = ['modern', 'classic', 'warm', 'night'] as const;
export type Theme = (typeof THEMES)[number];

const ORG = { id: 'org-e2e', name: 'Shohona Halal Mart', type: 'contractor', deletedAt: null };

/** YYYY-MM-DD in Seoul, `offset` days from today. */
export function seoulDay(offset = 0): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(
    new Date(Date.now() + offset * 86_400_000),
  );
}

/** A token the app accepts as fresh for an hour (it only reads `exp`). */
function token(): string {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${part({ alg: 'none' })}.${part({ exp: Math.floor(Date.now() / 1000) + 3600 })}.e2e`;
}

/** Seven days of sales ending today; `todayTotal` 0 is just after midnight. */
function salesReport(period: string, todayTotal: number) {
  const totals = [182_000, 240_500, 96_000, 310_000, 205_000, 268_000, todayTotal];
  const days = totals.map((total, i) => ({
    date: seoulDay(i - 6),
    total,
    units: Math.round(total / 4000),
    profit: Math.round(total * 0.22),
  }));
  const total = period === 'today' ? todayTotal : totals.reduce((a, b) => a + b, 0);
  const prev = period === 'today' ? totals[5] : 1_250_000;
  const products = [
    ['p1', 'Basmati rice 5 kg', 0.34],
    ['p2', 'Halal chicken 1 kg', 0.22],
    ['p3', 'Naan bread 4 pack', 0.15],
    ['p4', 'Pakistani mango juice', 0.1],
    ['p5', 'Lamb mince 500 g', 0.07],
  ] as const;
  return {
    period,
    from: days[0].date,
    to: days[6].date,
    total,
    units: Math.round(total / 4000),
    profit: Math.round(total * 0.22),
    unpricedUnits: 0,
    vat: Math.round(total / 11),
    cost: Math.round(total * 0.6),
    costedTotal: total,
    uncostedUnits: 0,
    previous: {
      total: prev,
      units: Math.round(prev / 4000),
      profit: Math.round(prev * 0.22),
      from: seoulDay(-13),
      to: seoulDay(-7),
    },
    days,
    products: total
      ? products.map(([productId, name, share]) => ({
          productId,
          name,
          total: Math.round(total * share),
          units: Math.max(1, Math.round((total * share) / 6000)),
          profit: Math.round(total * share * 0.2),
        }))
      : [],
  };
}

export interface MockOptions {
  theme?: Theme;
  /** Today's sales so far. */
  todayTotal?: number;
  /** `contractor` is a store. A distributor gets the Stores tab in the middle. */
  orgType?: 'contractor' | 'distributor';
  /** The signed-in person's role. A manager is an employee with the manager mark. */
  role?: 'admin' | 'manager' | 'employee';
  /** The person's language. */
  locale?: 'en' | 'ko' | 'uz' | 'ru';
}

export async function mockStore(
  page: Page,
  {
    theme = 'modern',
    todayTotal = 268_000,
    orgType = 'contractor',
    role = 'admin',
    locale = 'en',
  }: MockOptions = {},
) {
  const org = {
    ...ORG,
    type: orgType,
    name: orgType === 'distributor' ? 'Haydar Wholesale' : ORG.name,
  };
  await page.addInitScript(
    ([key, value]) => {
      try {
        window.localStorage.setItem(key, value);
        window.localStorage.setItem('haydar.store.org', 'org-e2e');
      } catch {
        // ignore
      }
    },
    ['haydar.store.theme', theme] as const,
  );
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  await page.route('**/session/**', (route) => json(route, { accessToken: token() }));
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/me')
      return json(route, {
        id: 'user-e2e',
        name: 'Shokhzod Test',
        email: 'owner@example.test',
        hasPassword: true,
        locale,
        memberships: [
          {
            id: 'm1',
            role: role === 'admin' ? 'admin' : 'employee',
            manager: role === 'manager',
            status: 'active',
            owner: role === 'admin',
            organization: org,
          },
        ],
        preferences: { lastOrganizationId: org.id, smartDefaults: true },
      });
    if (path === '/market/sales/report')
      return json(route, salesReport(url.searchParams.get('period') ?? 'today', todayTotal));
    if (path === '/market/sales/breakdown')
      return json(route, {
        total: 205_000,
        units: 51,
        rows: [
          { key: 'p1', label: 'Basmati rice 5 kg', total: 80_000, units: 4 },
          { key: 'p2', label: 'Halal chicken 1 kg', total: 54_000, units: 6 },
        ],
      });
    if (path === '/actions') return json(route, { items: [], total: 0 });
    if (path === '/finance/summary')
      return json(route, { totals: { outstanding: 0, pendingPayments: 0 } });
    if (path === '/market/stock/status')
      return json(route, {
        cover: 14,
        lowDays: 7,
        salesDays: 14,
        money: false,
        summary: {
          products: 0,
          inStock: 0,
          units: 0,
          valueAtCost: 0,
          valueAtPrice: 0,
          uncostedUnits: 0,
          unpricedUnits: 0,
          out: 0,
          low: 0,
          notSelling: 0,
          toOrder: 0,
          expiring: 0,
          expired: 0,
          neverStocked: true,
        },
      });
    if (path === '/me/telegram/store')
      return json(route, { available: true, connected: true, username: 'shohona' });
    if (path === '/checkout/bank-sms')
      return json(route, {
        settings: {
          bank: 'KB',
          suggestedBank: 'KB',
          enabled: true,
          nameLevel: 'normal',
          windowHours: 24,
          configured: true,
          webhookUrl: 'https://example.test/hook',
          secret: null,
          messages: [],
        },
      });
    if (route.request().method() !== 'GET') return json(route, {});
    if (path === '/dashboard/shifts' || path === '/dashboard/me')
      return json(route, { employees: [] });
    if (path === '/dashboard/home') return json(route, { tasks: [] });
    return json(route, { items: [], total: 0 });
  });
}

/** The shell's scroller on phone widths. */
export const SCROLLER = '[data-testid=shell-scroller]';
