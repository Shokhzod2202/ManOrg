import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import {
  type CustomSupplierAccess,
  type SupplierBalanceAgreement,
} from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { CustomSupplierMoneyService } from './custom-supplier-money.service';
import { type ProposeBalanceInput } from './supplier-access.schemas';
import { SupplierAccessService } from './supplier-access.service';

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Decided 2026-12-29 (owner, issue 167): "what you owe carries over only after both of you confirm
 * the amount." Either side names what was owed at the end of a day; the other confirms it or
 * answers with another amount, which takes its place. Until both said the same, nothing changes.
 *
 * Once agreed, the store's own record starts from that amount, unless it already comes to it. The
 * supplier sees amounts named here only, never the store's payments or what it counts itself.
 */
@Injectable()
export class SupplierBalanceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly access: SupplierAccessService,
    private readonly money: CustomSupplierMoneyService,
  ) {}

  forStore(user: AuthUser, org: OrgContext, customSupplierId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const a = await this.storeAccess(tx, org, customSupplierId);
      if (!a) return { supplier: null, open: null, agreed: null, asOf: null, count: null };
      const asOf = addDays(await this.today(tx, a.organizationId), -1);
      return {
        supplier: { id: a.supplierOrgId, name: await this.access.name(tx, a.supplierOrgId) },
        ...(await this.state(tx, org, a)),
        asOf,
        // The store's own number for that evening, to start from; null when it keeps none.
        count: await this.money.countAt(tx, org, customSupplierId, asOf),
      };
    });
  }

  forSupplier(user: AuthUser, org: OrgContext, accessId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const a = await this.activeShared(tx, org, accessId);
      return {
        ...(await this.state(tx, org, a)),
        asOf: addDays(await this.today(tx, a.organizationId), -1),
      };
    });
  }

  proposeByStore(
    user: AuthUser,
    org: OrgContext,
    customSupplierId: string,
    v: ProposeBalanceInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const a = await this.storeAccess(tx, org, customSupplierId);
      if (!a) throw Errors.notFound('Access');
      return this.propose(tx, user, org, a, v);
    });
  }

  proposeBySupplier(user: AuthUser, org: OrgContext, accessId: string, v: ProposeBalanceInput) {
    return this.db.run(dbContext(user, org), async (tx) =>
      this.propose(tx, user, org, await this.activeShared(tx, org, accessId), v),
    );
  }

  confirmByStore(user: AuthUser, org: OrgContext, customSupplierId: string, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const a = await this.storeAccess(tx, org, customSupplierId);
      if (!a) throw Errors.notFound('Access');
      return this.confirm(tx, user, org, a, id);
    });
  }

  confirmBySupplier(user: AuthUser, org: OrgContext, accessId: string, id: string) {
    return this.db.run(dbContext(user, org), async (tx) =>
      this.confirm(tx, user, org, await this.activeShared(tx, org, accessId), id),
    );
  }

  private async propose(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    a: CustomSupplierAccess,
    v: ProposeBalanceInput,
  ) {
    if (v.asOf >= (await this.today(tx, a.organizationId)))
      throw Errors.validation({ asOf: ['Pick yesterday or an earlier day.'] });
    // One at a time per page, so two amounts at once never both stay open.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`supplier-balance:${a.id}`}, 0))`;
    await tx.supplierBalanceAgreement.updateMany({
      where: { accessId: a.id, status: 'proposed' },
      data: { status: 'replaced', decidedById: user.userId, decidedAt: new Date() },
    });
    const row = await tx.supplierBalanceAgreement.create({
      data: {
        organizationId: a.organizationId,
        accessId: a.id,
        supplierOrgId: a.supplierOrgId,
        asOf: new Date(`${v.asOf}T00:00:00Z`),
        amount: v.amount,
        proposedByOrgId: org.organizationId,
        proposedById: user.userId,
      },
    });
    await this.tell(tx, org, a, 'payment.balance_proposed', row);
    await this.record(tx, user, org, a, 'propose', row);
    return this.state(tx, org, a);
  }

  private async confirm(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    a: CustomSupplierAccess,
    id: string,
  ) {
    // Only an amount the other side named, and only while it is still the open one.
    const row = await tx.supplierBalanceAgreement.findFirst({ where: { id, accessId: a.id } });
    if (!row) throw Errors.notFound('Amount');
    if (row.proposedByOrgId === org.organizationId)
      throw Errors.conflict('OWN_AMOUNT', 'The other side confirms this amount.');
    const r = await tx.supplierBalanceAgreement.updateMany({
      where: { id, status: 'proposed' },
      data: { status: 'agreed', decidedById: user.userId, decidedAt: new Date() },
    });
    if (r.count !== 1)
      throw Errors.conflict('AMOUNT_CHANGED', 'Another amount came in. Check it first.');
    await switchOrganization(tx, a.organizationId);
    await this.money.startFromAgreed(tx, user, a.organizationId, a.customSupplierId, {
      asOf: iso(row.asOf),
      amount: row.amount,
    });
    await switchOrganization(tx, org.organizationId);
    await this.tell(tx, org, a, 'payment.balance_agreed', row);
    await this.record(tx, user, org, a, 'agree', { ...row, status: 'agreed' });
    return this.state(tx, org, a);
  }

  /** The open amount and the last one both agreed on, as this side sees them. */
  private async state(tx: Tx, org: OrgContext, a: CustomSupplierAccess) {
    const last = (status: string) =>
      tx.supplierBalanceAgreement.findFirst({
        where: { accessId: a.id, status },
        orderBy: { createdAt: 'desc' },
      });
    const view = (r: SupplierBalanceAgreement | null) =>
      r && {
        id: r.id,
        asOf: iso(r.asOf),
        amount: r.amount,
        mine: r.proposedByOrgId === org.organizationId,
        decidedAt: r.decidedAt?.toISOString() ?? null,
      };
    return { open: view(await last('proposed')), agreed: view(await last('agreed')) };
  }

  private async storeAccess(tx: Tx, org: OrgContext, customSupplierId: string) {
    const s = await tx.customSupplier.findFirst({
      where: { id: customSupplierId, organizationId: org.organizationId },
      select: { id: true },
    });
    if (!s) throw Errors.notFound('Supplier');
    return tx.customSupplierAccess.findFirst({
      where: { organizationId: org.organizationId, customSupplierId, status: 'active' },
    });
  }

  private async activeShared(tx: Tx, org: OrgContext, id: string) {
    const a = await this.access.shared(tx, org, id);
    if (a.status !== 'active') throw Errors.conflict('NOT_ACTIVE', 'Accept this list first.');
    return a;
  }

  /** The day it is at the store, whose record this is. */
  private async today(tx: Tx, storeId: string) {
    const { timezone } = await tx.organization.findUniqueOrThrow({
      where: { id: storeId },
      select: { timezone: true },
    });
    return localDate(timezone);
  }

  /** Tells the other side's admins; the amount is money, so never a store's Managers. */
  private async tell(
    tx: Tx,
    org: OrgContext,
    a: CustomSupplierAccess,
    type: 'payment.balance_proposed' | 'payment.balance_agreed',
    row: SupplierBalanceAgreement,
  ) {
    const toStore = org.organizationId === a.supplierOrgId;
    const to = toStore ? a.organizationId : a.supplierOrgId;
    const partnerName = await this.access.name(tx, org.organizationId);
    await switchOrganization(tx, to);
    await this.notifications.notify(tx, {
      organizationId: to,
      userIds: await this.notifications.admins(tx, to),
      type,
      payload: {
        partnerName,
        amount: row.amount,
        asOf: iso(row.asOf),
        ...(toStore ? { customSupplierId: a.customSupplierId } : { accessId: a.id }),
      },
    });
    await switchOrganization(tx, org.organizationId);
  }

  /** Written where the person works, so each side finds its own steps in its own log. */
  private record(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    a: CustomSupplierAccess,
    what: 'propose' | 'agree',
    row: SupplierBalanceAgreement,
  ) {
    return this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: `supplier_balance.${what}`,
      entity: 'supplier_balance_agreement',
      entityId: row.id,
      after: { accessId: a.id, asOf: iso(row.asOf), amount: row.amount, status: row.status },
    });
  }
}
