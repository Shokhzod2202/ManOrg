import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { type Prisma } from '../generated/prisma/client';
import { CONTENT_TYPES, newKey } from '../storage/storage-keys';
import { StorageService } from '../storage/storage.service';
import { receiptType } from './custom-supplier-money.service';
import {
  type AddTaxInvoiceInput,
  type TaxInvoicesQuery,
  type UpdateTaxInvoiceInput,
} from './tax-invoices.schemas';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

type Kind = 'manual' | 'connected';
type Row = {
  id: string;
  customSupplierId: string | null;
  supplierOrgId: string | null;
  issuedOn: Date;
  supplyAmount: number;
  vat: number;
  approvalNumber: string | null;
  note: string | null;
  fileKey: string | null;
  removedAt: Date | null;
  version: number;
};

/**
 * Decided 2026-12-29 (owner, issue 167): the store logs every payment, files the tax invoices its
 * suppliers issued on Hometax, and sees the difference at the end of the tax period. It only keeps
 * track; nothing is issued and nobody else sees it. Works for Manual and connected suppliers.
 * Admins only; every change is audited and nothing is deleted.
 */
@Injectable()
export class TaxInvoicesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  /** Per supplier, what was paid and what was invoiced (with VAT) in the chosen days. */
  async compare(user: AuthUser, org: OrgContext, q: TaxInvoicesQuery) {
    const range = { gte: day(q.from), lte: day(q.to) };
    const r = await this.db.run(dbContext(user, org), async (tx) => {
      const invoices = await tx.supplierTaxInvoice.findMany({
        where: { organizationId: org.organizationId, issuedOn: range },
        orderBy: [{ issuedOn: 'desc' }, { createdAt: 'desc' }],
      });
      const manualPaid = await tx.customSupplierPayment.groupBy({
        by: ['supplierId'],
        where: { organizationId: org.organizationId, removedAt: null, paidOn: range },
        _sum: { amount: true },
      });
      // A connected supplier's payments live with the supplier; the store reads its own.
      const connectedPaid = await tx.payment.groupBy({
        by: ['organizationId'],
        where: { contractorOrgId: org.organizationId, status: 'approved', paymentDate: range },
        _sum: { approvedAmount: true },
      });
      const manuals = await tx.customSupplier.findMany({
        where: { organizationId: org.organizationId },
        select: { id: true, name: true },
      });
      const links = await tx.contractorLink.findMany({
        where: { contractorOrgId: org.organizationId },
        select: { organizationId: true, status: true },
      });
      const ids = new Set([
        ...links.filter((l) => l.status === 'approved').map((l) => l.organizationId),
        ...connectedPaid.map((p) => p.organizationId),
        ...invoices.flatMap((i) => (i.supplierOrgId ? [i.supplierOrgId] : [])),
      ]);
      const orgs = await tx.organization.findMany({
        where: { id: { in: [...ids] } },
        select: { id: true, name: true },
      });
      return { invoices, manualPaid, connectedPaid, manuals, orgs };
    });
    const paid = new Map<string, number>([
      ...r.manualPaid.map((p) => [p.supplierId, p._sum.amount ?? 0] as const),
      ...r.connectedPaid.map((p) => [p.organizationId, p._sum.approvedAmount ?? 0] as const),
    ]);
    const suppliers = [
      ...r.manuals.map((s) => ({ kind: 'manual' as Kind, ...s })),
      ...r.orgs.map((s) => ({ kind: 'connected' as Kind, ...s })),
    ];
    const invoices = await Promise.all(r.invoices.map((i) => this.shown(i)));
    const items = suppliers
      .map((s) => {
        const mine = invoices.filter((i) => i.supplierId === s.id);
        const counted = mine.filter((i) => !i.removed);
        const invoiced = counted.reduce((n, i) => n + i.total, 0);
        const paidHere = paid.get(s.id) ?? 0;
        return {
          kind: s.kind,
          supplierId: s.id,
          name: s.name,
          paid: paidHere,
          invoiced,
          supplyAmount: counted.reduce((n, i) => n + i.supplyAmount, 0),
          vat: counted.reduce((n, i) => n + i.vat, 0),
          // More than 0: paid, but not invoiced yet.
          difference: paidHere - invoiced,
          invoices: mine,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const sum = (k: 'paid' | 'invoiced' | 'supplyAmount' | 'vat' | 'difference') =>
      items.reduce((n, i) => n + i[k], 0);
    return {
      from: q.from,
      to: q.to,
      totals: {
        paid: sum('paid'),
        invoiced: sum('invoiced'),
        supplyAmount: sum('supplyAmount'),
        vat: sum('vat'),
        difference: sum('difference'),
      },
      items,
    };
  }

  async add(
    user: AuthUser,
    org: OrgContext,
    input: AddTaxInvoiceInput,
    file: Express.Multer.File | undefined,
  ) {
    const ext = file ? receiptType(file, 'file') : null;
    const row = await this.db.run(dbContext(user, org), async (tx) => {
      await this.assertSupplier(tx, org, input.supplierKind, input.supplierId);
      await this.assertIssuedOn(tx, org, input.issuedOn);
      await this.assertNumberFree(tx, org, input.approvalNumber);
      let fileKey: string | null = null;
      if (file && ext) {
        fileKey = newKey(org.organizationId, 'document', ext);
        await this.storage.put(fileKey, file.buffer, CONTENT_TYPES[ext]);
      }
      const i = await tx.supplierTaxInvoice.create({
        data: {
          organizationId: org.organizationId,
          customSupplierId: input.supplierKind === 'manual' ? input.supplierId : null,
          supplierOrgId: input.supplierKind === 'connected' ? input.supplierId : null,
          issuedOn: day(input.issuedOn),
          supplyAmount: input.supplyAmount,
          vat: input.vat,
          approvalNumber: input.approvalNumber ?? null,
          note: input.note || null,
          fileKey,
          createdById: user.userId,
        },
      });
      await this.record(tx, user, org, 'add', null, i);
      return i;
    });
    return this.shown(row);
  }

  async update(
    user: AuthUser,
    org: OrgContext,
    id: string,
    version: number,
    input: UpdateTaxInvoiceInput,
  ) {
    const row = await this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      if (before.removedAt)
        throw Errors.conflict('INVOICE_REMOVED', 'Put this tax invoice back before changing it.');
      if (input.issuedOn !== undefined) await this.assertIssuedOn(tx, org, input.issuedOn);
      await this.assertNumberFree(tx, org, input.approvalNumber, id);
      const after = await this.change(tx, org, id, version, {
        ...(input.issuedOn !== undefined ? { issuedOn: day(input.issuedOn) } : {}),
        ...(input.supplyAmount !== undefined ? { supplyAmount: input.supplyAmount } : {}),
        ...(input.vat !== undefined ? { vat: input.vat } : {}),
        ...(input.approvalNumber !== undefined ? { approvalNumber: input.approvalNumber } : {}),
        ...(input.note !== undefined ? { note: input.note || null } : {}),
      });
      await this.record(tx, user, org, 'update', before, after);
      return after;
    });
    return this.shown(row);
  }

  /** Adds the invoice's file, or a new one in its place; the old file is kept in storage. */
  async setFile(
    user: AuthUser,
    org: OrgContext,
    id: string,
    file: Express.Multer.File | undefined,
  ) {
    if (!file) throw Errors.validation({ file: ['Attach the tax invoice.'] });
    const ext = receiptType(file, 'file');
    const row = await this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      const fileKey = newKey(org.organizationId, 'document', ext);
      await this.storage.put(fileKey, file.buffer, CONTENT_TYPES[ext]);
      const after = await this.change(tx, org, id, before.version, { fileKey });
      await this.record(tx, user, org, 'file', before, after);
      return after;
    });
    return this.shown(row);
  }

  async setRemoved(user: AuthUser, org: OrgContext, id: string, version: number, removed: boolean) {
    const row = await this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      if ((before.removedAt !== null) === removed)
        throw Errors.conflict(
          removed ? 'INVOICE_REMOVED' : 'INVOICE_NOT_REMOVED',
          removed ? 'This tax invoice was already removed.' : 'This tax invoice is not removed.',
        );
      if (!removed) await this.assertNumberFree(tx, org, before.approvalNumber, id);
      const after = await this.change(tx, org, id, version, {
        removedAt: removed ? new Date() : null,
      });
      await this.record(tx, user, org, removed ? 'remove' : 'restore', before, after);
      return after;
    });
    return this.shown(row);
  }

  private view(i: Row) {
    return {
      id: i.id,
      supplierKind: (i.customSupplierId ? 'manual' : 'connected') as Kind,
      supplierId: (i.customSupplierId ?? i.supplierOrgId)!,
      issuedOn: iso(i.issuedOn),
      supplyAmount: i.supplyAmount,
      vat: i.vat,
      total: i.supplyAmount + i.vat,
      approvalNumber: i.approvalNumber,
      note: i.note,
      removed: i.removedAt !== null,
    };
  }

  private async shown(i: Row) {
    return {
      ...this.view(i),
      fileUrl: i.fileKey ? await this.storage.signedUrl(i.fileKey) : null,
      version: i.version,
    };
  }

  private async record(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    what: 'add' | 'update' | 'file' | 'remove' | 'restore',
    before: Row | null,
    after: Row,
  ) {
    const kept = (i: Row) => ({ ...this.view(i), file: i.fileKey !== null });
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: `supplier_tax_invoice.${what}`,
      entity: 'supplier_tax_invoice',
      entityId: after.id,
      ...(before ? { before: kept(before) } : {}),
      after: kept(after),
    });
  }

  private async change(
    tx: Tx,
    org: OrgContext,
    id: string,
    version: number,
    data: Prisma.SupplierTaxInvoiceUncheckedUpdateManyInput,
  ) {
    const result = await tx.supplierTaxInvoice.updateMany({
      where: { id, organizationId: org.organizationId, version },
      data: { ...data, version: { increment: 1 } },
    });
    if (result.count === 0) throw Errors.versionConflict();
    return tx.supplierTaxInvoice.findUniqueOrThrow({ where: { id } });
  }

  private async find(tx: Tx, org: OrgContext, id: string) {
    const i = await tx.supplierTaxInvoice.findFirst({
      where: { id, organizationId: org.organizationId },
    });
    if (!i) throw Errors.notFound('Tax invoice');
    return i;
  }

  /** One of the store's own Manual suppliers, or a supplier it is or was connected with. */
  private async assertSupplier(tx: Tx, org: OrgContext, kind: Kind, id: string) {
    const found =
      kind === 'manual'
        ? await tx.customSupplier.findFirst({
            where: { id, organizationId: org.organizationId },
            select: { id: true },
          })
        : await tx.contractorLink.findFirst({
            where: { organizationId: id, contractorOrgId: org.organizationId },
            select: { id: true },
          });
    if (!found) throw Errors.notFound('Supplier');
  }

  private async assertIssuedOn(tx: Tx, org: OrgContext, issuedOn: string) {
    const { timezone } = await tx.organization.findUniqueOrThrow({
      where: { id: org.organizationId },
      select: { timezone: true },
    });
    if (issuedOn > localDate(timezone))
      throw Errors.validation({ issuedOn: ['Pick today or an earlier day.'] });
  }

  private async assertNumberFree(
    tx: Tx,
    org: OrgContext,
    approvalNumber: string | null | undefined,
    exceptId?: string,
  ) {
    if (!approvalNumber) return;
    // One at a time per number, so two people filing the same invoice keep it once.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${org.organizationId}:tax-invoice:${approvalNumber}`}, 0))`;
    const same = await tx.supplierTaxInvoice.findFirst({
      where: {
        organizationId: org.organizationId,
        approvalNumber,
        removedAt: null,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { issuedOn: true },
    });
    if (same)
      throw Errors.conflict(
        'ALREADY_FILED',
        `This tax invoice is already here, issued ${iso(same.issuedOn)}.`,
      );
  }
}
