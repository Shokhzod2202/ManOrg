import { describe, expect, it } from 'vitest';
import { memberCan } from '../common/request-context';
import { resolveBotAccess } from './bot-access';
import { EMPLOYEE_ACCESS_KEYS, resolveEmployeeAccess } from './employee-access';
import {
  type Actor,
  actorFor,
  BOT_BY_SETTING,
  BAKERY_PRODUCTION,
  BOT_NEVER,
  CAPABILITIES,
  can,
  type Capability,
  CONTRACTOR_EMPLOYEE_NEVER,
  grantFor,
  MANAGER_GRANTS,
  type OrgSettings,
} from './permissions';

const ACTORS: Actor[] = ['employee', 'org_admin', 'contractor_admin', 'contractor_manager', 'bot'];
const ALL = Object.keys(CAPABILITIES) as Capability[];
const defaults: OrgSettings = {
  employeeAccess: resolveEmployeeAccess({}),
  botAccess: resolveBotAccess({}),
};
const allOpen: OrgSettings = {
  employeeAccess: Object.fromEntries(
    EMPLOYEE_ACCESS_KEYS.map((k) => [k, true]),
  ) as OrgSettings['employeeAccess'],
  botAccess: { decideApplications: true, manageMembers: true, manageEmployeeAccess: true },
};
const withEmployee = (patch: Partial<OrgSettings['employeeAccess']>): OrgSettings => ({
  ...defaults,
  employeeAccess: { ...defaults.employeeAccess, ...patch },
});

describe('actorFor', () => {
  it('maps organization type and role to the matrix actor', () => {
    expect(actorFor('provider', 'admin')).toBe('org_admin');
    expect(actorFor('provider', 'employee')).toBe('employee');
    expect(actorFor('contractor', 'admin')).toBe('contractor_admin');
    // Decided 2026-11-29: contractor organizations have employees too.
    expect(actorFor('contractor', 'employee')).toBe('employee');
  });
});

describe('permission matrix (spec section 2)', () => {
  const phase0: [Capability, Record<Actor, boolean>][] = [
    [
      'applications.decide',
      {
        employee: false,
        org_admin: true,
        contractor_admin: true,
        contractor_manager: false,
        bot: false,
      },
    ],
    [
      'members.manage',
      {
        employee: false,
        org_admin: true,
        contractor_admin: true,
        contractor_manager: false,
        bot: false,
      },
    ],
    [
      'organization.create',
      {
        employee: false,
        org_admin: true,
        contractor_admin: true,
        contractor_manager: false,
        bot: false,
      },
    ],
    [
      'organization.apply',
      {
        employee: true,
        org_admin: false,
        contractor_admin: true,
        contractor_manager: true,
        bot: false,
      },
    ],
  ];

  it.each(phase0)('%s is granted exactly as the spec says, by default', (capability, expected) => {
    for (const actor of ACTORS) {
      expect({ actor, allowed: can(actor, capability, defaults) }).toEqual({
        actor,
        allowed: expected[actor],
      });
    }
  });

  it('contractor admins run their own staff like a bakery admin (decided 2026-11-29)', () => {
    for (const capability of [
      'members.manage',
      'applications.decide',
      'shifts.set',
      'punch.edit',
      'tasks.manage',
      'products.manage',
      'ingredients.manage',
      'hours.read',
      'advances.manage',
    ] as const) {
      expect({ capability, grant: grantFor('contractor_admin', capability) }).toEqual({
        capability,
        grant: 'any',
      });
    }
    // Selling stays with bakeries.
    for (const capability of ['deliveries.record', 'orders.markMade', 'wall.manage'] as const) {
      expect(can('contractor_admin', capability, allOpen)).toBe(false);
    }
  });

  it('contractor employees never see orders, deliveries or money', () => {
    const contractor = { ...allOpen, organizationType: 'contractor' as const };
    const provider = { ...allOpen, organizationType: 'provider' as const };
    for (const capability of CONTRACTOR_EMPLOYEE_NEVER) {
      expect({ capability, ok: memberCan('employee', capability, contractor, false) }).toEqual({
        capability,
        ok: false,
      });
    }
    expect(memberCan('employee', 'deliveries.read', provider, false)).toBe(true);
    expect(memberCan('employee', 'punch.self', contractor, false)).toBe(true);
    expect(memberCan('employee', 'tasks.complete', contractor, false)).toBe(true);
  });

  it('only a producer has bakery production (decided 2026-12-06)', () => {
    const provider = { ...allOpen, organizationType: 'provider' as const };
    for (const type of ['contractor', 'distributor'] as const) {
      const org = { ...allOpen, organizationType: type };
      for (const capability of BAKERY_PRODUCTION) {
        for (const actor of ['employee', 'org_admin', 'contractor_admin'] as const) {
          expect({ type, actor, capability, ok: memberCan(actor, capability, org, true) }).toEqual({
            type,
            actor,
            capability,
            ok: false,
          });
        }
      }
      // Staff work stays open to stores and distributors.
      expect(memberCan('contractor_admin', 'tasks.manage', org, false)).toBe(true);
      expect(memberCan('employee', 'tasks.complete', org, false)).toBe(true);
      expect(memberCan('contractor_admin', 'market.products.manage', org, false)).toBe(true);
    }
    expect(memberCan('org_admin', 'recipes.manage', provider, false)).toBe(true);
    expect(memberCan('employee', 'output.log', provider, false)).toBe(true);
  });

  it('only employees and store managers punch and complete tasks, and only for themselves', () => {
    for (const capability of ['punch.self', 'tasks.complete', 'punch.requestChange'] as const) {
      expect(ACTORS.filter((a) => can(a, capability, allOpen))).toEqual([
        'employee',
        'contractor_manager',
      ]);
      expect(grantFor('employee', capability)).toBe('own');
      expect(grantFor('contractor_manager', capability)).toBe('own');
    }
  });

  it('contractor admins see only their own orders, deliveries and payments', () => {
    for (const capability of [
      'organization.readAll',
      'orders.readHistory',
      'deliveries.read',
      'payments.view',
    ] as const) {
      expect({ capability, grant: grantFor('contractor_admin', capability) }).toEqual({
        capability,
        grant: 'own',
      });
    }
    expect(can('contractor_admin', 'payments.review', allOpen)).toBe(false);
  });

  it('the bakery admin logs payments and the contractor admin confirms them (PAY-9 to PAY-12)', () => {
    expect(can('org_admin', 'payments.log', allOpen)).toBe(true);
    expect(can('contractor_admin', 'payments.log', allOpen)).toBe(false);
    expect(grantFor('contractor_admin', 'payments.confirm')).toBe('own');
    expect(can('org_admin', 'payments.confirm', allOpen)).toBe(false);
  });

  it('lists every actor for every capability', () => {
    for (const [capability, grants] of Object.entries(CAPABILITIES)) {
      expect({ capability, actors: Object.keys(grants).sort() }).toEqual({
        capability,
        actors: [...ACTORS].sort(),
      });
    }
  });
});

describe('store manager (decided 2026-12-26)', () => {
  /** What an admin of a store may do and a manager may not. */
  const CLOSED: Capability[] = [
    // Organization management
    'organization.create',
    'employeeAccess.manage',
    'location.manage',
    'notifications.manage',
    'agentKeys.manage',
    'market.profile.manage',
    'market.documents.manage',
    'market.subscription.read',
    // People and approvals of hours
    'members.manage',
    'applications.decide',
    'punch.edit',
    'advances.manage',
    'teams.manageShared',
    // Payments, refunds and what clients pay into
    'finance.view',
    'payments.view',
    'payments.submit',
    'payments.confirm',
    'market.customSuppliers.money',
    'market.taxInvoices.manage',
    'market.supplierReminders.manage',
    'market.supplierAccess.give',
    'settlement.view',
    'prices.manage',
    'checkout.manage',
    'checkout.refund',
    'checkout.transfers.reapprove',
    'checkout.pay_later',
    'checkout.coupons.adjust',
    'checkout.membership.manage',
    'checkout.points.adjust',
    'checkout.coupon_groups.manage',
    // Expenses and sales reports
    'market.expenses.manage',
    'market.sales.read',
  ];

  it('is a choice made for every power of a store admin', () => {
    // Fails when a new capability is added: open it in MANAGER_GRANTS or list it above.
    const admin = ALL.filter(
      (c) => can('contractor_admin', c, allOpen) && !BAKERY_PRODUCTION.has(c),
    );
    const undecided = admin.filter((c) => !(c in MANAGER_GRANTS) && !CLOSED.includes(c));
    expect(undecided).toEqual([]);
    for (const c of CLOSED)
      expect({ c, ok: can('contractor_manager', c, allOpen) }).toEqual({ c, ok: false });
  });

  it('never has more than an admin, except their own shift and tasks', () => {
    const more = ALL.filter(
      (c) => can('contractor_manager', c, allOpen) && !can('contractor_admin', c, allOpen),
    );
    expect(more.sort()).toEqual(['punch.requestChange', 'punch.self', 'tasks.complete']);
  });

  it('does everything staff of a store do', () => {
    const staff = ALL.filter((c) =>
      memberCan('employee', c, { ...defaults, organizationType: 'contractor' }, false),
    );
    expect(staff.filter((c) => !can('contractor_manager', c, defaults))).toEqual(['teams.manage']);
  });

  it('exists only in a store and only for a staff membership', () => {
    expect(actorFor('contractor', 'employee', true)).toBe('contractor_manager');
    expect(actorFor('provider', 'employee', true)).toBe('employee');
    expect(actorFor('distributor', 'employee', true)).toBe('employee');
    expect(actorFor('contractor', 'admin', true)).toBe('contractor_admin');
  });
});

describe('AI bot (decided 2026-11-13)', () => {
  it('has the provider admin’s grants, except setting-dependent and never-allowed ones', () => {
    for (const capability of ALL) {
      if (BOT_NEVER.has(capability) || BOT_BY_SETTING[capability]) continue;
      expect({ capability, bot: grantFor('bot', capability) }).toEqual({
        capability,
        bot: grantFor('org_admin', capability),
      });
    }
  });

  it('sees the orders, the monthly list, payments and finance', () => {
    for (const capability of [
      'orders.readDueNext',
      'orders.readHistory',
      'deliveries.read',
      'payments.view',
      'payments.review',
      'finance.view',
      'settlement.view',
      'prices.manage',
      'ingredients.readPrices',
    ] as const) {
      expect({ capability, bot: can('bot', capability, defaults) }).toEqual({
        capability,
        bot: true,
      });
    }
  });

  it('approves applications, manages admins or changes employee access only when switched on', () => {
    const cases = [
      ['applications.decide', 'decideApplications'],
      ['members.manage', 'manageMembers'],
      ['employeeAccess.manage', 'manageEmployeeAccess'],
    ] as const;
    for (const [capability, key] of cases) {
      expect(can('bot', capability, defaults)).toBe(false);
      expect(
        can('bot', capability, { ...defaults, botAccess: { ...defaults.botAccess, [key]: true } }),
      ).toBe(true);
    }
  });

  it('can never change its own permissions or join organizations, whatever is switched on', () => {
    for (const capability of [
      'botAccess.manage',
      'organization.create',
      'organization.apply',
    ] as const) {
      expect(can('bot', capability, allOpen)).toBe(false);
    }
  });

  it('never acts as an employee or a contractor for them', () => {
    for (const capability of [
      'punch.self',
      'tasks.complete',
      'orders.place',
      'deliveries.confirm',
      'payments.submit',
      'payments.confirm',
    ] as const) {
      expect(can('bot', capability, allOpen)).toBe(false);
    }
  });

  it('bot switches never give employees anything', () => {
    for (const capability of Object.keys(BOT_BY_SETTING) as Capability[]) {
      expect(can('employee', capability, allOpen)).toBe(false);
    }
  });
});

describe('employee access setting (decided 2026-11-12)', () => {
  const gated = ALL.filter((c) => typeof grantFor('employee', c) === 'object');

  it('can only ever open read access, never writes', () => {
    expect(gated.length).toBeGreaterThan(0);
    for (const capability of gated) {
      expect(capability).toMatch(/\.(read\w*|view)$/);
    }
  });

  it('starts with everyone’s shifts and the orders due next open, everything else closed', () => {
    expect(gated.filter((c) => can('employee', c, defaults)).sort()).toEqual([
      'orders.readDueNext',
      'shifts.read',
    ]);
  });

  it('follows each switch', () => {
    expect(can('employee', 'orders.readHistory', defaults)).toBe(false);
    expect(can('employee', 'orders.readHistory', withEmployee({ ordersHistory: true }))).toBe(true);
    expect(can('employee', 'payments.view', withEmployee({ finance: true }))).toBe(true);
    expect(can('employee', 'orders.readDueNext', withEmployee({ ordersDueNext: false }))).toBe(
      false,
    );
  });

  it('is denied when the settings are unknown', () => {
    expect(can('employee', 'shifts.read')).toBe(false);
  });

  it('never lets employees edit orders, touch money or change settings, whatever is switched on', () => {
    for (const capability of [
      'orders.edit',
      'orders.place',
      'payments.review',
      'payments.submit',
      'payments.log',
      'payments.confirm',
      'prices.manage',
      'settlement.edit',
      'settlement.close',
      'employeeAccess.manage',
      'botAccess.manage',
    ] as const) {
      expect(can('employee', capability, allOpen)).toBe(false);
    }
  });
});

describe('resolveEmployeeAccess', () => {
  it('fills missing areas with defaults and ignores unknown or malformed values', () => {
    expect(resolveEmployeeAccess({ ordersHistory: true, finance: 'yes', bogus: true })).toEqual({
      ...defaults.employeeAccess,
      ordersHistory: true,
    });
    expect(resolveEmployeeAccess(null)).toEqual(defaults.employeeAccess);
  });
});
