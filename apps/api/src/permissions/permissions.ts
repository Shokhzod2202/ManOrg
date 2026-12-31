import { type MembershipRole, type OrganizationType } from '../generated/prisma/client';
import { type BotAccess, type BotAccessKey } from './bot-access';
import { type EmployeeAccess, type EmployeeAccessKey } from './employee-access';

/**
 * Permission matrix from docs/SPEC.md section 2 and docs/F-001.md section 3, with the product
 * owner's decisions in docs/DECISIONS.md. Checked on the server only (CLAUDE.md rule 2).
 *
 * Actors:
 * - employee          an employee of a bakery organization
 * - org_admin         an admin of a bakery organization ("Organization Admin" / "Bakery Admin")
 * - contractor_admin  an admin of a contractor organization
 * - contractor_manager  a manager of a store (decided 2026-12-26): a staff membership with more
 *                     areas open, listed in MANAGER_GRANTS; everything else is closed
 * - bot               the AI bot acting inside one organization for its admin (phase 2)
 *
 * Grants: 'any' (all records in the organization), 'own' (the caller's own records; services
 * enforce the "own" part), false, { setting } for employee reads the admin switches on or off in
 * Employee access, or { botSetting } for bot powers the admin switches on in Bot permissions.
 *
 * "org_admin" is the admin of a provider organization: a bakery, a cake shop or any producer that
 * sells to contractors (decided 2026-11-13).
 */
export type Actor = 'employee' | 'org_admin' | 'contractor_admin' | 'contractor_manager' | 'bot';
export type Grant =
  'any' | 'own' | false | { setting: EmployeeAccessKey } | { botSetting: BotAccessKey };

/** The organization settings some grants depend on. */
export interface OrgSettings {
  employeeAccess: EmployeeAccess;
  botAccess: BotAccess;
}
type Row = { employee: Grant; org_admin: Grant; contractor_admin: Grant };

const setting = (key: EmployeeAccessKey) => ({ setting: key }) as const;

/*
 * Decided 2026-11-29: every organization runs its own staff. Contractor organizations have
 * employees too (they apply and the admin approves), with punch cards, shifts, tasks, output,
 * hours, products and ingredients like a bakery, so `contractor_admin` holds the provider admin's
 * staff powers. Buying and selling stay by type: contractor employees see no orders, deliveries
 * or money (CONTRACTOR_EMPLOYEE_NEVER).
 */
const MATRIX = {
  // Spec section 2, main table
  'organization.create': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'organization.apply': { employee: 'own', org_admin: false, contractor_admin: 'own' },
  'applications.decide': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'members.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  // Decided 2026-12-26 (owner): the names of the team, for giving out tasks. Without
  // members.manage only names and jobs come back, no email addresses and nobody removed.
  'members.read': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'shifts.set': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'shifts.read': { employee: setting('allShifts'), org_admin: 'any', contractor_admin: 'any' },
  'punch.self': { employee: 'own', org_admin: false, contractor_admin: false },
  'punch.edit': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'punch.requestChange': { employee: 'own', org_admin: false, contractor_admin: false },
  'output.log': { employee: 'own', org_admin: 'any', contractor_admin: 'any' },
  'tasks.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'tasks.complete': { employee: 'own', org_admin: false, contractor_admin: false },
  // Decided 2026-12-04: react to and comment on done tasks; employees on tasks that were theirs.
  'tasks.feedback': { employee: 'own', org_admin: 'any', contractor_admin: 'any' },
  'products.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'products.setAvailability': { employee: false, org_admin: 'any', contractor_admin: false },
  'ingredients.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'orders.place': { employee: false, org_admin: false, contractor_admin: 'own' },
  'orders.edit': { employee: false, org_admin: 'any', contractor_admin: 'own' },
  'deliveries.record': { employee: false, org_admin: 'any', contractor_admin: false },
  'deliveries.confirm': { employee: false, org_admin: false, contractor_admin: 'own' },
  // Decided 2026-11-28: either side asks for a correction of a recorded delivery; the other side
  // decides (the service checks it is the other side).
  'deliveries.requestChange': { employee: false, org_admin: 'any', contractor_admin: 'own' },
  'deliveries.decideChange': { employee: false, org_admin: 'any', contractor_admin: 'own' },
  'organization.readAll': { employee: false, org_admin: 'any', contractor_admin: 'own' },
  'ingredients.order': { employee: 'any', org_admin: 'any', contractor_admin: 'any' },
  'ingredients.fulfil': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  // Decided 2026-12-03: whoever receives the goods confirms they arrived; buying stays with admins.
  'ingredients.check': { employee: 'any', org_admin: 'any', contractor_admin: 'any' },
  'ingredients.assignResponsibility': {
    employee: false,
    org_admin: 'any',
    contractor_admin: 'any',
  },
  'teams.manage': { employee: 'own', org_admin: false, contractor_admin: false },
  // Decided 2026-11-13: admins create shared teams of employees who work together.
  'teams.manageShared': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  // Decided 2026-11-13: workers tick products as made on the production board.
  'orders.markMade': { employee: 'any', org_admin: 'any', contractor_admin: false },
  // Spec section 2, "Added capabilities"
  'output.logTeam': { employee: 'own', org_admin: 'any', contractor_admin: 'any' },

  // Reads employees get when the admin opens the area in Employee access (decided 2026-11-12).
  'orders.readDueNext': {
    employee: setting('ordersDueNext'),
    org_admin: 'any',
    contractor_admin: false,
  },
  'orders.readHistory': {
    employee: setting('ordersHistory'),
    org_admin: 'any',
    contractor_admin: 'own',
  },
  'deliveries.read': { employee: setting('deliveries'), org_admin: 'any', contractor_admin: 'own' },
  'output.readAll': { employee: setting('outputAll'), org_admin: 'any', contractor_admin: 'any' },
  'ingredients.readPrices': {
    employee: setting('ingredientPrices'),
    org_admin: 'any',
    contractor_admin: 'any',
  },
  // Decided 2026-11-13: anyone at the provider accepts added products or larger quantities in a
  // contractor's change request; smaller quantities and removals need orders.edit (the admin).
  'orders.acceptAdditions': { employee: 'any', org_admin: 'any', contractor_admin: false },
  'employeeAccess.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'botAccess.manage': { employee: false, org_admin: 'any', contractor_admin: false },
  // Phase 2 (spec section 9): the bakery location and the arrival prompt.
  'location.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  // Phase 2 (spec section 10): the Bot screen is in the admin app only.
  'bot.use': { employee: false, org_admin: 'any', contractor_admin: false },

  // Decided 2026-11-30: worked hours from punch cards (each person their own) and salary
  // advances ("avans"), which admins log when they transfer the money.
  // Decided 2026-11-28: private links that show the wall screen without an account.
  'wall.manage': { employee: false, org_admin: 'any', contractor_admin: false },
  // Decided 2026-12-03: Telegram groups and topics that take contractors' orders and get
  // delivery posts.
  'telegramGroups.manage': { employee: false, org_admin: 'any', contractor_admin: false },
  // Decided 2026-12-10 (owner): who gets which notification, per type and role.
  'notifications.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  // Decided 2026-11-29: API keys for outside bots (the service also checks the owner).
  // Decided 2026-11-30: contractor owners make keys for their own side too.
  'agentKeys.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'hours.read': { employee: 'own', org_admin: 'any', contractor_admin: 'any' },
  // Decided 2026-11-30: recipes for products. Admins write them; everyone reads them and cooks
  // from them (each person their own cooking; admins see everyone's).
  'recipes.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'recipes.read': { employee: 'any', org_admin: 'any', contractor_admin: 'any' },
  'recipes.cook': { employee: 'own', org_admin: 'any', contractor_admin: 'any' },
  'advances.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },

  // Store platform (decided 2026-12-04, docs/store/DESIGN.md). A distributor's admin is an
  // org_admin (a seller, like a producer); a store's admin is a contractor_admin.
  'market.products.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'market.products.read': { employee: 'any', org_admin: 'any', contractor_admin: 'any' },
  'market.tiers.manage': { employee: false, org_admin: 'any', contractor_admin: false },
  'market.catalog.browse': { employee: false, org_admin: false, contractor_admin: 'own' },
  // Decided 2026-12-13 (owner): a store's own private suppliers (no Haydar account). Store admins
  // only, like ordering from a real supplier.
  'market.customSuppliers.manage': { employee: false, org_admin: false, contractor_admin: 'any' },
  // Decided 2026-12-29 (owner, issue 167): what a store owes a Manual supplier and what it paid.
  // Admins only, like payments to a connected one, so not the store's Manager.
  'market.customSuppliers.money': { employee: false, org_admin: false, contractor_admin: 'any' },
  // Tax invoices suppliers issued, compared with what the store paid: admins only for that reason.
  'market.taxInvoices.manage': { employee: false, org_admin: false, contractor_admin: 'any' },
  // The store's own reminders about a supplier: two of the three are about money, so admins only.
  // Decided 2026-12-29 (owner, issue 167): the store's owner side decides who sees a supplier's page;
  // a distributor's admins look after the lists stores shared with them.
  'market.supplierAccess.give': { employee: false, org_admin: false, contractor_admin: 'any' },
  'market.sharedLists.manage': { employee: false, org_admin: 'any', contractor_admin: false },
  'market.supplierReminders.manage': { employee: false, org_admin: false, contractor_admin: 'any' },
  'market.profile.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  // M3 inventory: staff receive, count and write off stock; corrections are admin-only.
  'market.stock.read': { employee: 'any', org_admin: 'any', contractor_admin: 'any' },
  'market.stock.move': { employee: 'any', org_admin: 'any', contractor_admin: 'any' },
  'market.stock.adjust': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'market.stock.settings': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  // M4: operation manuals (the store app's name for recipes) and expenses.
  'market.manuals.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'market.manuals.read': { employee: 'any', org_admin: 'any', contractor_admin: 'any' },
  'market.expenses.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  // Decided 2026-12-09 (owner): sales in money are for admins; staff record sales but never see totals.
  'market.sales.read': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  // M5: the organization's plan, and the announcements its people receive.
  'market.subscription.read': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  // Decided 2026-12-08 (owner): chat between a store and a supplier, documents each side shares,
  // and the seller deciding a buyer's request to change its business details.
  'market.chat': { employee: false, org_admin: 'any', contractor_admin: 'own' },
  'market.documents.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'market.documents.read': { employee: false, org_admin: 'any', contractor_admin: 'own' },
  'market.details.decide': { employee: false, org_admin: 'any', contractor_admin: false },

  // Decided 2026-12-09 (owner, docs/client/MANUAL.md section 3): Handheld Checkout in a store.
  // Clients are not members; their endpoints check the client profile instead (client.guard.ts).
  'checkout.passes.check': { employee: 'any', org_admin: false, contractor_admin: 'any' },
  'checkout.transfers.review': { employee: 'any', org_admin: false, contractor_admin: 'any' },
  'checkout.purchases.read': { employee: 'any', org_admin: false, contractor_admin: 'any' },
  'checkout.clients.read': { employee: false, org_admin: false, contractor_admin: 'any' },
  'checkout.manage': { employee: false, org_admin: false, contractor_admin: 'any' },
  // Decided 2026-12-26 (owner): what clients see and pay per item: the menu, app prices, new
  // products and unknown barcodes. The bank account, auto-confirm and coupon offers stay in
  // checkout.manage.
  'checkout.catalog.manage': { employee: false, org_admin: false, contractor_admin: 'any' },
  // Decided 2026-12-30: giving a membership or ending one moves coupon money, so admins only.
  'checkout.membership.manage': { employee: false, org_admin: false, contractor_admin: 'any' },
  'checkout.coupons.adjust': { employee: false, org_admin: false, contractor_admin: 'any' },
  'checkout.refund': { employee: false, org_admin: false, contractor_admin: 'any' },
  // Decided 2026-12-10 (owner): approving a rejected transfer moves money, so admins only.
  'checkout.transfers.reapprove': { employee: false, org_admin: false, contractor_admin: 'any' },
  // Decided 2026-12-30: who owes for Pay later, and marking one paid or returned. Money, so admins.
  'checkout.pay_later': { employee: false, org_admin: false, contractor_admin: 'any' },
  // Decided 2026-12-10 (owner): points are money-like, so admins change them.
  'checkout.points.adjust': { employee: false, org_admin: false, contractor_admin: 'any' },
  // Decided 2026-12-10 (owner): staff who check transfers also answer clients' messages.
  'checkout.chat': { employee: 'any', org_admin: false, contractor_admin: 'any' },
  // The service also checks the caller owns every store in the group.
  'checkout.coupon_groups.manage': { employee: false, org_admin: false, contractor_admin: 'any' },

  // docs/F-001.md section 3 (built after the MVP gate)
  'prices.manage': { employee: false, org_admin: 'any', contractor_admin: 'any' },
  'finance.view': { employee: setting('finance'), org_admin: 'any', contractor_admin: 'own' },
  // Decided 2026-12-26 (owner): the invoices themselves (what was delivered and its price), apart
  // from what was paid and what is owed (finance.view), so a store's manager can check goods.
  'invoices.read': { employee: setting('finance'), org_admin: 'any', contractor_admin: 'own' },
  'payments.submit': { employee: false, org_admin: false, contractor_admin: 'own' },
  'payments.view': { employee: setting('finance'), org_admin: 'any', contractor_admin: 'own' },
  'payments.review': { employee: false, org_admin: 'any', contractor_admin: false },
  // PAY-9 to PAY-12 (decided 2026-12-05): the bakery logs, the contractor confirms or disputes.
  'payments.log': { employee: false, org_admin: 'any', contractor_admin: false },
  'payments.confirm': { employee: false, org_admin: false, contractor_admin: 'own' },
  'settlement.edit': { employee: false, org_admin: 'any', contractor_admin: false },
  'settlement.view': { employee: setting('finance'), org_admin: 'any', contractor_admin: 'own' },
  'settlement.close': { employee: false, org_admin: 'any', contractor_admin: false },
} as const satisfies Record<string, Row>;

export type Capability = keyof typeof MATRIX;

/** Decided 2026-11-29: the trading side a contractor's employees never see. */
export const CONTRACTOR_EMPLOYEE_NEVER: ReadonlySet<Capability> = new Set<Capability>([
  'orders.readDueNext',
  'orders.readHistory',
  'orders.acceptAdditions',
  'orders.markMade',
  'deliveries.read',
  'finance.view',
  'invoices.read',
  'payments.view',
  'settlement.view',
]);

/**
 * Decided 2026-12-26 (owner): a store's manager does an admin's work except organization
 * management, payments (with refunds and transfer history), people, approving or editing punches,
 * expenses and sales reports. An allow-list on purpose: a capability added later stays closed to
 * managers until someone opens it here (permissions.test.ts asks for that choice). Unlike admins
 * they keep a punch card, and like staff they cannot change it.
 */
export const MANAGER_GRANTS: Readonly<Partial<Record<Capability, Grant>>> = {
  'organization.apply': 'own',
  'organization.readAll': 'own',
  'members.read': 'any',
  'shifts.set': 'any',
  'shifts.read': 'any',
  'punch.self': 'own',
  'punch.requestChange': 'own',
  'hours.read': 'own',
  'tasks.manage': 'any',
  'tasks.complete': 'own',
  'tasks.feedback': 'any',
  'orders.place': 'own',
  'orders.edit': 'own',
  'orders.readHistory': 'own',
  'deliveries.read': 'own',
  'deliveries.confirm': 'own',
  'deliveries.requestChange': 'own',
  'deliveries.decideChange': 'own',
  'invoices.read': 'own',
  'market.products.manage': 'any',
  'market.products.read': 'any',
  'market.catalog.browse': 'own',
  'market.customSuppliers.manage': 'any',
  'market.stock.read': 'any',
  'market.stock.move': 'any',
  'market.stock.adjust': 'any',
  'market.stock.settings': 'any',
  'market.manuals.manage': 'any',
  'market.manuals.read': 'any',
  'market.chat': 'own',
  'market.documents.read': 'own',
  'checkout.passes.check': 'any',
  'checkout.transfers.review': 'any',
  'checkout.purchases.read': 'any',
  'checkout.clients.read': 'any',
  'checkout.chat': 'any',
  'checkout.catalog.manage': 'any',
};

/**
 * Decided 2026-12-06 (docs/store/DESIGN.md, "Bakery app and store organizations"): bakery
 * production belongs to producers only. A store or a distributor never logs output, keeps recipes
 * or ingredients, orders ingredients or keeps Bakery products; stores keep their items in the store
 * app's stock (market.*). Existing rows stay in the database; they are just not reachable.
 */
export const BAKERY_PRODUCTION: ReadonlySet<Capability> = new Set<Capability>([
  'output.log',
  'output.logTeam',
  'output.readAll',
  'products.manage',
  'products.setAvailability',
  'ingredients.manage',
  'ingredients.order',
  'ingredients.fulfil',
  'ingredients.check',
  'ingredients.assignResponsibility',
  'ingredients.readPrices',
  'recipes.manage',
  'recipes.read',
  'recipes.cook',
  'orders.markMade',
]);

/**
 * The bot acts for the provider admin and can see and do everything the admin can (decided
 * 2026-11-13), with two exceptions. Every bot write is still previewed and confirmed by the admin
 * and audited as the bot (spec section 10); no bot tool deletes anything (CLAUDE.md rule 7).
 */
/** Off by default; the admin may switch each on in Bot permissions. */
export const BOT_BY_SETTING: Readonly<Partial<Record<Capability, BotAccessKey>>> = {
  'applications.decide': 'decideApplications',
  'members.manage': 'manageMembers',
  'members.read': 'manageMembers',
  'employeeAccess.manage': 'manageEmployeeAccess',
};

/** Never: the bot cannot widen its own powers or act as a person joining an organization. */
export const BOT_NEVER: ReadonlySet<Capability> = new Set<Capability>([
  'botAccess.manage',
  // A bot does not stand at the stove.
  'recipes.cook',
  // Praise and remarks on someone's work come from a person.
  'tasks.feedback',
  'bot.use',
  'agentKeys.manage',
  'telegramGroups.manage',
  'organization.create',
  'organization.apply',
]);

function botGrant(capability: Capability, row: Row): Grant {
  if (BOT_NEVER.has(capability)) return false;
  const key = BOT_BY_SETTING[capability];
  if (key) return row.org_admin === false ? false : { botSetting: key };
  return row.org_admin;
}

export const CAPABILITIES: Record<Capability, Record<Actor, Grant>> = Object.fromEntries(
  (Object.entries(MATRIX) as [Capability, Row][]).map(([capability, row]) => [
    capability,
    {
      ...row,
      contractor_manager: MANAGER_GRANTS[capability] ?? false,
      bot: botGrant(capability, row),
    },
  ]),
) as Record<Capability, Record<Actor, Grant>>;

export function actorFor(
  organizationType: OrganizationType,
  role: MembershipRole,
  manager = false,
): Actor {
  if (role === 'employee')
    return manager && organizationType === 'contractor' ? 'contractor_manager' : 'employee';
  return organizationType === 'contractor' ? 'contractor_admin' : 'org_admin';
}

export function grantFor(actor: Actor, capability: Capability): Grant {
  return CAPABILITIES[capability][actor];
}

/**
 * Whether the actor may use the capability. Setting-dependent grants need the organization's
 * resolved settings; without them they are denied.
 */
export function can(actor: Actor, capability: Capability, settings?: OrgSettings): boolean {
  const grant = grantFor(actor, capability);
  if (grant === false) return false;
  if (typeof grant === 'object') {
    if ('setting' in grant) return settings?.employeeAccess[grant.setting] === true;
    return settings?.botAccess[grant.botSetting] === true;
  }
  return true;
}
