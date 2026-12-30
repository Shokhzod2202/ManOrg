import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { TYPE_LABEL } from '../common/org-types';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { type Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import {
  CONTENT_TYPES,
  type FileKind,
  newKey,
  parseKey,
  sniffImage,
  sniffProof,
} from '../storage/storage-keys';
import { StorageService } from '../storage/storage.service';
import {
  type BusinessDetails,
  type CreateDocumentInput,
  type DecideChangeInput,
  type SendMessageInput,
} from './partners.schemas';

export const MAX_CHAT_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const PAGE = 50;

const dateOnly = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

interface Pair {
  linkId: string;
  sellerId: string;
  buyerId: string;
  partnerId: string;
  iAmSeller: boolean;
  buyerDetails: Prisma.JsonValue | null;
  version: number;
}

interface ChatPair {
  sellerId: string;
  buyerId: string;
  /** Set when they are not connected: the page the supplier looks after for the store. */
  access: { id: string; customSupplierId: string } | null;
}

/**
 * Decided 2026-12-08 (owner): what a store and a supplier share on the store's page for that
 * supplier (and the supplier's page for that store): starred products, chat, documents and the
 * buyer's business details, which change only when the seller accepts. Nothing is deleted.
 */
@Injectable()
export class PartnersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The approved link between this organization and the partner, in either direction. */
  private async pair(tx: Tx, me: string, partnerId: string): Promise<Pair> {
    const link = await tx.contractorLink.findFirst({
      where: {
        status: 'approved',
        OR: [
          { organizationId: me, contractorOrgId: partnerId },
          { organizationId: partnerId, contractorOrgId: me },
        ],
      },
      select: {
        id: true,
        organizationId: true,
        contractorOrgId: true,
        buyerDetails: true,
        version: true,
      },
    });
    if (!link) throw Errors.notFound('Partner');
    return {
      linkId: link.id,
      sellerId: link.organizationId,
      buyerId: link.contractorOrgId,
      partnerId,
      iAmSeller: link.organizationId === me,
      buyerDetails: link.buyerDetails,
      version: link.version,
    };
  }

  /**
   * Decided 2026-12-29 (owner, issue 167): who may write to each other. Connected partners, and a
   * store with the supplier that looks after one of its Manual suppliers. The second pair is not
   * connected: it shares nothing else here, and stays one page in each other's lists.
   */
  private async chatPair(tx: Tx, me: string, partnerId: string): Promise<ChatPair> {
    const link = await tx.contractorLink.findFirst({
      where: {
        status: 'approved',
        OR: [
          { organizationId: me, contractorOrgId: partnerId },
          { organizationId: partnerId, contractorOrgId: me },
        ],
      },
      select: { organizationId: true, contractorOrgId: true },
    });
    if (link) return { sellerId: link.organizationId, buyerId: link.contractorOrgId, access: null };
    const access = await tx.customSupplierAccess.findFirst({
      where: {
        status: 'active',
        OR: [
          { organizationId: me, supplierOrgId: partnerId },
          { organizationId: partnerId, supplierOrgId: me },
        ],
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, organizationId: true, supplierOrgId: true, customSupplierId: true },
    });
    if (!access) throw Errors.notFound('Partner');
    return { sellerId: access.supplierOrgId, buyerId: access.organizationId, access };
  }

  /** Runs `fn` inside another organization (RLS) and comes back. */
  private async inside<T>(tx: Tx, orgId: string, back: string, fn: () => Promise<T>) {
    await switchOrganization(tx, orgId);
    try {
      return await fn();
    } finally {
      await switchOrganization(tx, back);
    }
  }

  private async tellPartner(
    tx: Tx,
    me: string,
    partnerId: string,
    type: string,
    payload: Prisma.InputJsonObject,
  ) {
    await this.inside(tx, partnerId, me, async () => {
      const admins = await this.notifications.adminsAndManagers(tx, partnerId);
      await this.notifications.notify(tx, {
        organizationId: partnerId,
        userIds: admins,
        type,
        payload,
      });
    });
  }

  private async upload(org: OrgContext, file: Express.Multer.File | undefined, kind: FileKind) {
    const image = kind === 'chat';
    if (!file) throw Errors.validation({ file: [image ? 'Attach a photo.' : 'Attach a file.'] });
    const max = image ? MAX_CHAT_IMAGE_BYTES : MAX_DOCUMENT_BYTES;
    if (file.size > max)
      throw Errors.validation({
        file: [image ? 'Use a photo of at most 8 MB.' : 'Use a file of at most 10 MB.'],
      });
    const ext = image ? sniffImage(file.buffer) : sniffProof(file.buffer);
    if (!ext)
      throw Errors.validation({
        file: [image ? 'Use a JPEG, PNG or WebP photo.' : 'Use a PDF, JPEG, PNG or WebP file.'],
      });
    const key = newKey(org.organizationId, kind, ext);
    await this.storage.put(key, file.buffer, CONTENT_TYPES[ext]);
    return { key, url: await this.storage.signedUrl(key) };
  }

  private async assertKey(org: OrgContext, key: string, kind: FileKind, field: string) {
    const parsed = parseKey(key);
    if (
      !parsed ||
      parsed.organizationId !== org.organizationId ||
      parsed.kind !== kind ||
      !(await this.storage.exists(key))
    ) {
      throw Errors.validation({ [field]: ['Upload the file first and send its key.'] });
    }
  }

  // ---------------------------------------------------------------- starred products

  /** A store stars a product in a supplier's catalog (or takes the star off). */
  star(user: AuthUser, org: OrgContext, supplierId: string, productId: string, starred: boolean) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const p = await this.pair(tx, org.organizationId, supplierId);
      if (p.iAmSeller) throw Errors.notFound('Supplier');
      const product = await this.inside(tx, supplierId, org.organizationId, () =>
        tx.product.findFirst({
          where: { id: productId, organizationId: supplierId, deletedAt: null, hidden: false },
          select: { id: true },
        }),
      );
      if (!product) throw Errors.notFound('Product');
      await tx.productStar.upsert({
        where: { organizationId_productId: { organizationId: org.organizationId, productId } },
        create: { organizationId: org.organizationId, productId, starred },
        update: { starred },
      });
      return { productId, starred };
    });
  }

  // ---------------------------------------------------------------- chat

  uploadChatImage(org: OrgContext, file: Express.Multer.File | undefined) {
    return this.upload(org, file, 'chat').then((r) => ({ imageKey: r.key, imageUrl: r.url }));
  }

  private async presentMessages(
    tx: Tx,
    me: string,
    rows: {
      id: string;
      senderOrgId: string;
      senderUserId: string;
      body: string;
      imageKey: string | null;
      createdAt: Date;
    }[],
  ) {
    const people = await tx.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.senderUserId))] } },
      select: { id: true, name: true },
    });
    const names = new Map(people.map((u) => [u.id, u.name]));
    const items = [];
    for (const r of rows) {
      items.push({
        id: r.id,
        mine: r.senderOrgId === me,
        senderName: names.get(r.senderUserId) ?? null,
        body: r.body,
        imageUrl: r.imageKey ? await this.storage.signedUrl(r.imageKey) : null,
        createdAt: r.createdAt.toISOString(),
      });
    }
    return items;
  }

  /** The newest messages with a partner (oldest first), or the page before `before`. */
  messages(user: AuthUser, org: OrgContext, partnerId: string, before?: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const p = await this.chatPair(tx, org.organizationId, partnerId);
      const rows = await tx.partnerMessage.findMany({
        where: {
          organizationId: p.sellerId,
          contractorOrgId: p.buyerId,
          ...(before ? { createdAt: { lt: new Date(before) } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: PAGE + 1,
      });
      const more = rows.length > PAGE;
      const page = rows.slice(0, PAGE).reverse();
      const read = await tx.partnerChatRead.findUnique({
        where: {
          organizationId_partnerOrgId: {
            organizationId: org.organizationId,
            partnerOrgId: partnerId,
          },
        },
      });
      return {
        items: await this.presentMessages(tx, org.organizationId, page),
        hasOlder: more,
        lastReadAt: read?.lastReadAt.toISOString() ?? null,
      };
    });
  }

  send(user: AuthUser, org: OrgContext, partnerId: string, input: SendMessageInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const p = await this.chatPair(tx, org.organizationId, partnerId);
      if (input.imageKey) await this.assertKey(org, input.imageKey, 'chat', 'imageKey');
      const row = await tx.partnerMessage.create({
        data: {
          organizationId: p.sellerId,
          contractorOrgId: p.buyerId,
          senderOrgId: org.organizationId,
          senderUserId: user.userId,
          body: input.body,
          imageKey: input.imageKey,
        },
      });
      await this.markRead(tx, org.organizationId, partnerId, row.createdAt);
      const from = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
        select: { name: true },
      });
      await this.tellPartner(tx, org.organizationId, partnerId, 'chat.message', {
        partnerId: org.organizationId,
        partnerName: from.name,
        preview: input.body ? input.body.slice(0, 120) : '📷',
        // Opens the page the two share, as each of them has it.
        ...(!p.access
          ? {}
          : p.buyerId === partnerId
            ? { customSupplierId: p.access.customSupplierId }
            : { accessId: p.access.id }),
      });
      const [item] = await this.presentMessages(tx, org.organizationId, [row]);
      return item;
    });
  }

  private markRead(tx: Tx, me: string, partnerId: string, at: Date) {
    return tx.partnerChatRead.upsert({
      where: { organizationId_partnerOrgId: { organizationId: me, partnerOrgId: partnerId } },
      create: { organizationId: me, partnerOrgId: partnerId, lastReadAt: at },
      update: { lastReadAt: at },
    });
  }

  read(user: AuthUser, org: OrgContext, partnerId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.chatPair(tx, org.organizationId, partnerId);
      await this.markRead(tx, org.organizationId, partnerId, new Date());
      return { ok: true };
    });
  }

  /** Every partner with the last message and how many of theirs are unread. */
  chats(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const me = org.organizationId;
      const links = await tx.contractorLink.findMany({
        where: { status: 'approved', OR: [{ organizationId: me }, { contractorOrgId: me }] },
        include: {
          bakery: { select: { id: true, name: true } },
          contractor: { select: { id: true, name: true } },
        },
      });
      const pairs = links.map((l) => ({
        sellerId: l.organizationId,
        buyerId: l.contractorOrgId,
        partner: l.organizationId === me ? l.contractor : l.bakery,
        manualSupplierId: null as string | null,
        sharedListId: null as string | null,
      }));
      const lookedAfter = await tx.customSupplierAccess.findMany({
        where: { status: 'active', OR: [{ organizationId: me }, { supplierOrgId: me }] },
        orderBy: { createdAt: 'asc' },
        include: {
          organization: { select: { id: true, name: true } },
          supplierOrg: { select: { id: true, name: true } },
        },
      });
      for (const a of lookedAfter) {
        const partner = a.organizationId === me ? a.supplierOrg : a.organization;
        // One chat per partner, also with two pages or a connection beside them.
        if (pairs.some((p) => p.partner.id === partner.id)) continue;
        pairs.push({
          sellerId: a.supplierOrgId,
          buyerId: a.organizationId,
          partner,
          manualSupplierId: a.organizationId === me ? a.customSupplierId : null,
          sharedListId: a.supplierOrgId === me ? a.id : null,
        });
      }
      const reads = await tx.partnerChatRead.findMany({ where: { organizationId: me } });
      const readAt = new Map(reads.map((r) => [r.partnerOrgId, r.lastReadAt]));
      const items = [];
      for (const { partner, ...l } of pairs) {
        const where = { organizationId: l.sellerId, contractorOrgId: l.buyerId };
        const last = await tx.partnerMessage.findFirst({
          where,
          orderBy: { createdAt: 'desc' },
        });
        const since = readAt.get(partner.id);
        const unread = await tx.partnerMessage.count({
          where: {
            ...where,
            senderOrgId: partner.id,
            ...(since ? { createdAt: { gt: since } } : {}),
          },
        });
        items.push({
          partnerId: partner.id,
          partnerName: partner.name,
          unread,
          manualSupplierId: l.manualSupplierId,
          sharedListId: l.sharedListId,
          last: last
            ? {
                body: last.body,
                photo: last.imageKey !== null,
                mine: last.senderOrgId === me,
                createdAt: last.createdAt.toISOString(),
              }
            : null,
        });
      }
      items.sort((a, b) => (b.last?.createdAt ?? '').localeCompare(a.last?.createdAt ?? ''));
      return { items };
    });
  }

  // ---------------------------------------------------------------- documents

  uploadDocumentFile(org: OrgContext, file: Express.Multer.File | undefined) {
    return this.upload(org, file, 'document').then((r) => ({ fileKey: r.key, fileUrl: r.url }));
  }

  private async presentDocs(
    rows: {
      id: string;
      kind: string;
      title: string;
      fileKey: string;
      validUntil: Date | null;
      createdAt: Date;
    }[],
  ) {
    const items = [];
    for (const d of rows) {
      const ext = parseKey(d.fileKey)?.ext ?? null;
      items.push({
        id: d.id,
        kind: d.kind,
        title: d.title,
        validUntil: isoDay(d.validUntil),
        fileUrl: await this.storage.signedUrl(d.fileKey),
        fileType: ext === 'pdf' ? 'pdf' : 'image',
        createdAt: d.createdAt.toISOString(),
      });
    }
    return items;
  }

  private activeDocs(tx: Tx, orgId: string) {
    return tx.orgDocument.findMany({
      where: { organizationId: orgId, archivedAt: null },
      orderBy: [{ kind: 'asc' }, { createdAt: 'desc' }],
    });
  }

  myDocuments(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => ({
      items: await this.presentDocs(await this.activeDocs(tx, org.organizationId)),
    }));
  }

  addDocument(user: AuthUser, org: OrgContext, input: CreateDocumentInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.assertKey(org, input.fileKey, 'document', 'fileKey');
      const row = await tx.orgDocument.create({
        data: {
          organizationId: org.organizationId,
          kind: input.kind,
          title: input.title,
          fileKey: input.fileKey,
          validUntil: dateOnly(input.validUntil),
          createdById: user.userId,
        },
      });
      const after = { kind: row.kind, title: row.title, validUntil: isoDay(row.validUntil) };
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'document.add',
        entity: 'org_document',
        entityId: row.id,
        after,
      });
      const [item] = await this.presentDocs([row]);
      return item;
    });
  }

  /** Takes a document off the shared list; the row and the file are kept. */
  removeDocument(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const row = await tx.orgDocument.findFirst({
        where: { id, organizationId: org.organizationId, archivedAt: null },
      });
      if (!row) throw Errors.notFound('Document');
      await tx.orgDocument.update({ where: { id }, data: { archivedAt: new Date() } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'document.remove',
        entity: 'org_document',
        entityId: id,
        before: { kind: row.kind, title: row.title, validUntil: isoDay(row.validUntil) },
      });
      return { ok: true };
    });
  }

  // ---------------------------------------------------------------- shared with a partner

  private currentDetails(o: {
    name: string;
    businessNumber: string | null;
    representative: string | null;
    address: string | null;
    phone: string | null;
    invoiceEmail: string | null;
    contactEmail: string | null;
  }): BusinessDetails {
    return {
      businessName: o.name,
      businessNumber: o.businessNumber,
      representative: o.representative,
      address: o.address,
      phone: o.phone,
      invoiceEmail: o.invoiceEmail ?? o.contactEmail,
    };
  }

  private presentChange(c: {
    id: string;
    details: Prisma.JsonValue;
    status: string;
    note: string | null;
    createdAt: Date;
    decidedAt: Date | null;
  }) {
    return {
      id: c.id,
      details: c.details as unknown as BusinessDetails,
      status: c.status,
      note: c.note,
      createdAt: c.createdAt.toISOString(),
      decidedAt: c.decidedAt?.toISOString() ?? null,
    };
  }

  /**
   * Everything the two sides share: the partner's contact details and documents, the buyer's
   * business details as the seller uses them, and the requests to change those.
   */
  shared(user: AuthUser, org: OrgContext, partnerId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const me = org.organizationId;
      const p = await this.pair(tx, me, partnerId);
      const select = {
        id: true,
        name: true,
        type: true,
        address: true,
        phone: true,
        contactEmail: true,
        invoiceEmail: true,
        businessNumber: true,
        representative: true,
      } as const;
      const [partner, buyer] = await Promise.all([
        tx.organization.findUniqueOrThrow({ where: { id: partnerId }, select }),
        tx.organization.findUniqueOrThrow({ where: { id: p.buyerId }, select }),
      ]);
      const docs = await this.inside(tx, partnerId, me, () => this.activeDocs(tx, partnerId));
      const changes = await tx.partnerDetailChange.findMany({
        where: { organizationId: p.sellerId, contractorOrgId: p.buyerId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });
      return {
        role: p.iAmSeller ? 'seller' : 'buyer',
        partner: {
          id: partner.id,
          name: partner.name,
          typeLabel: TYPE_LABEL[partner.type],
          address: partner.address,
          phone: partner.phone,
          contactEmail: partner.contactEmail,
          invoiceEmail: partner.invoiceEmail,
          businessNumber: partner.businessNumber,
          representative: partner.representative,
        },
        documents: await this.presentDocs(docs),
        buyerDetails:
          (p.buyerDetails as unknown as BusinessDetails | null) ?? this.currentDetails(buyer),
        buyerDetailsAccepted: p.buyerDetails !== null,
        changes: changes.map((c) => this.presentChange(c)),
      };
    });
  }

  /** The buyer asks the seller to use new business details. */
  requestChange(user: AuthUser, org: OrgContext, partnerId: string, details: BusinessDetails) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const p = await this.pair(tx, org.organizationId, partnerId);
      if (p.iAmSeller)
        throw Errors.forbidden('Only the buying side asks to change its details here.');
      const waiting = await tx.partnerDetailChange.findFirst({
        where: { organizationId: p.sellerId, contractorOrgId: p.buyerId, status: 'pending' },
        select: { id: true },
      });
      if (waiting)
        throw Errors.conflict(
          'CHANGE_WAITING',
          'Your earlier request is still waiting for the supplier.',
        );
      const row = await tx.partnerDetailChange.create({
        data: {
          organizationId: p.sellerId,
          contractorOrgId: p.buyerId,
          details: details as unknown as Prisma.InputJsonObject,
          requestedById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'partner.details.request',
        entity: 'partner_detail_change',
        entityId: row.id,
        before: p.buyerDetails as object | null,
        after: { partnerId, details },
      });
      const from = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
        select: { name: true },
      });
      await this.tellPartner(tx, org.organizationId, partnerId, 'partner.details.request', {
        partnerId: org.organizationId,
        partnerName: from.name,
      });
      return this.presentChange(row);
    });
  }

  /** The seller accepts (the details it uses change) or turns down a buyer's request. */
  decideChange(user: AuthUser, org: OrgContext, changeId: string, input: DecideChangeInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const c = await tx.partnerDetailChange.findFirst({
        where: { id: changeId, organizationId: org.organizationId },
      });
      if (!c) throw Errors.notFound('Change request');
      if (c.status !== 'pending')
        throw Errors.conflict('ALREADY_DECIDED', 'This request was already decided.');
      const p = await this.pair(tx, org.organizationId, c.contractorOrgId);
      const now = new Date();
      const updated = await tx.partnerDetailChange.update({
        where: { id: c.id },
        data: {
          status: input.accept ? 'accepted' : 'rejected',
          note: input.note,
          decidedById: user.userId,
          decidedAt: now,
        },
      });
      if (input.accept) {
        await tx.contractorLink.update({
          where: { id: p.linkId },
          data: { buyerDetails: c.details as Prisma.InputJsonValue, version: { increment: 1 } },
        });
      }
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: input.accept ? 'partner.details.accept' : 'partner.details.reject',
        entity: 'contractor_link',
        entityId: p.linkId,
        before: p.buyerDetails as object | null,
        after: input.accept ? (c.details as object) : { rejected: c.id, note: input.note },
      });
      const from = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
        select: { name: true },
      });
      await this.tellPartner(tx, org.organizationId, c.contractorOrgId, 'partner.details.decided', {
        partnerId: org.organizationId,
        partnerName: from.name,
        accepted: input.accept,
      });
      return this.presentChange(updated);
    });
  }
}
