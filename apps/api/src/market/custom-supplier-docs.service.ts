import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { CONTENT_TYPES, newKey, parseKey } from '../storage/storage-keys';
import { StorageService } from '../storage/storage.service';
import {
  type AddSupplierDocumentInput,
  type SupplierDetailsInput,
} from './custom-supplier-docs.schemas';
import { receiptType } from './custom-supplier-money.service';

const DETAILS = {
  businessNumber: true,
  representative: true,
  address: true,
  phone: true,
  invoiceEmail: true,
} as const;
type Details = Record<keyof typeof DETAILS, string | null>;
interface DocRow {
  id: string;
  kind: string;
  title: string;
  fileKey: string;
  validUntil: Date | null;
  createdAt: Date;
}
const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

/**
 * Decided 2026-12-29 (owner, issue 167): a Manual supplier has the Documents tab a connected one
 * has. The store fills in its business details and files its documents (business registration,
 * halal certificate); they stay private to the store, also when the supplier is public. Whoever may
 * edit Manual suppliers may change them (admins and Managers). Every change is audited.
 */
@Injectable()
export class CustomSupplierDocsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async list(user: AuthUser, org: OrgContext, id: string) {
    const { s, docs } = await this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.find(tx, org, id);
      const docs = await tx.customSupplierDocument.findMany({
        where: { organizationId: org.organizationId, supplierId: id, archivedAt: null },
        orderBy: [{ kind: 'asc' }, { createdAt: 'desc' }],
      });
      return { s, docs };
    });
    return {
      details: this.detailsOf(s),
      documents: await Promise.all(docs.map((d) => this.shown(d))),
      version: s.version,
    };
  }

  async setDetails(
    user: AuthUser,
    org: OrgContext,
    id: string,
    version: number,
    input: SupplierDetailsInput,
  ) {
    await this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      const result = await tx.customSupplier.updateMany({
        where: { id, organizationId: org.organizationId, version },
        data: { ...input, version: { increment: 1 } },
      });
      if (result.count === 0) throw Errors.versionConflict();
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'custom_supplier.details',
        entity: 'custom_supplier',
        entityId: id,
        before: this.detailsOf(before),
        after: { ...this.detailsOf(before), ...input },
      });
    });
    return this.list(user, org, id);
  }

  async add(
    user: AuthUser,
    org: OrgContext,
    id: string,
    input: AddSupplierDocumentInput,
    file: Express.Multer.File | undefined,
  ) {
    if (!file) throw Errors.validation({ file: ['Attach the document.'] });
    const ext = receiptType(file, 'file');
    const row = await this.db.run(dbContext(user, org), async (tx) => {
      await this.find(tx, org, id);
      const fileKey = newKey(org.organizationId, 'document', ext);
      await this.storage.put(fileKey, file.buffer, CONTENT_TYPES[ext]);
      const d = await tx.customSupplierDocument.create({
        data: {
          organizationId: org.organizationId,
          supplierId: id,
          kind: input.kind,
          title: input.title,
          fileKey,
          validUntil: input.validUntil ? new Date(`${input.validUntil}T00:00:00Z`) : null,
          createdById: user.userId,
        },
      });
      await this.record(tx, user, org, 'add', d.id, { after: this.audited(id, d) });
      return d;
    });
    return this.shown(row);
  }

  /** Takes a document off the list; the row and the file are kept. */
  remove(user: AuthUser, org: OrgContext, id: string, documentId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const d = await tx.customSupplierDocument.findFirst({
        where: {
          id: documentId,
          supplierId: id,
          organizationId: org.organizationId,
          archivedAt: null,
        },
      });
      if (!d) throw Errors.notFound('Document');
      await tx.customSupplierDocument.update({
        where: { id: documentId },
        data: { archivedAt: new Date() },
      });
      await this.record(tx, user, org, 'remove', documentId, { before: this.audited(id, d) });
      return { ok: true };
    });
  }

  private detailsOf(s: Details): Details {
    return {
      businessNumber: s.businessNumber,
      representative: s.representative,
      address: s.address,
      phone: s.phone,
      invoiceEmail: s.invoiceEmail,
    };
  }

  private async shown(d: DocRow) {
    return {
      id: d.id,
      kind: d.kind,
      title: d.title,
      validUntil: iso(d.validUntil),
      fileUrl: await this.storage.signedUrl(d.fileKey),
      fileType: parseKey(d.fileKey)?.ext === 'pdf' ? 'pdf' : 'image',
      createdAt: d.createdAt.toISOString(),
    };
  }

  private audited(supplierId: string, d: DocRow) {
    return { supplierId, kind: d.kind, title: d.title, validUntil: iso(d.validUntil) };
  }

  private async record(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    what: 'add' | 'remove',
    entityId: string,
    values: { before?: object; after?: object },
  ) {
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: `custom_supplier_document.${what}`,
      entity: 'custom_supplier_document',
      entityId,
      ...values,
    });
  }

  private async find(tx: Tx, org: OrgContext, id: string) {
    const s = await tx.customSupplier.findFirst({
      where: { id, organizationId: org.organizationId },
      select: { id: true, version: true, ...DETAILS },
    });
    if (!s) throw Errors.notFound('Supplier');
    return s;
  }
}
